package main

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"log"
	"math/big"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"github.com/awcullen/opcua/server"
	"github.com/awcullen/opcua/ua"
)

var (
	opcuaPort          = envOrInt("OPCUA_PORT", 4840)
	hostname           = envOr("OPCUA_HOSTNAME", "opcua-server")
	machinesFile       = envOr("MACHINES_FILE", "machines.json")
	simulationInterval = envOrInt("SIMULATION_INTERVAL_MS", 2000)
	mqttBrokerURL      = envOr("MQTT_BROKER_URL", "mqtt://localhost:1883")
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envOrInt(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

type MachinesConfig struct {
	Clusters []struct {
		ClusterID string `json:"clusterId"`
		Name      string `json:"name"`
	} `json:"clusters"`
	Machines []struct {
		MachineID   string   `json:"machineId"`
		ClusterID   string   `json:"clusterId"`
		SensorTypes []string `json:"sensorTypes"`
		IntervalMs  int      `json:"intervalMs"`
		Enabled     bool     `json:"enabled"`
	} `json:"machines"`
}

func main() {
	// Load machines config
	data, err := os.ReadFile(machinesFile)
	if err != nil {
		log.Fatalf("Failed to read machines config: %v", err)
	}
	var config MachinesConfig
	if err := json.Unmarshal(data, &config); err != nil {
		log.Fatalf("Failed to parse machines config: %v", err)
	}

	// Ensure PKI directory with self-signed certificate
	if err := ensurePKI(); err != nil {
		log.Fatalf("Failed to create PKI: %v", err)
	}

	endpointURL := fmt.Sprintf("opc.tcp://%s:%d/UA/IIoTServer", hostname, opcuaPort)

	srv, err := server.New(
		ua.ApplicationDescription{
			ApplicationURI: fmt.Sprintf("urn:%s:IIoTServer", hostname),
			ProductURI:     "http://iiot-poc/opcua-server",
			ApplicationName: ua.LocalizedText{
				Text:   "IIoT OPC UA Server",
				Locale: "en",
			},
			ApplicationType: ua.ApplicationTypeServer,
			DiscoveryURLs:   []string{endpointURL},
		},
		"./pki/server.crt",
		"./pki/server.key",
		endpointURL,
		server.WithAuthenticateAnonymousIdentityFunc(func(userIdentity ua.AnonymousIdentity, applicationURI string, endpointURL string) error {
			return nil
		}),
		server.WithSecurityPolicyNone(true),
		server.WithInsecureSkipVerify(),
	)
	if err != nil {
		log.Fatalf("Failed to create OPC UA server: %v", err)
	}

	// Build address space
	buildAddressSpace(srv, &config)

	log.Printf("OPC UA Server started on %s", endpointURL)
	log.Printf("  Port: %d", opcuaPort)
	log.Printf("  Resource path: /UA/IIoTServer")
	log.Printf("  Machines: %d", len(config.Machines))
	log.Printf("  Clusters: %d", len(config.Clusters))

	// Start simulation
	startSimulation(&config, simulationInterval)
	log.Printf("Sensor simulation started (interval: %dms)", simulationInterval)

	// Start MQTT command handler
	go initMQTTCommandHandler(mqttBrokerURL, simulationInterval)

	log.Printf("--- OPC UA Server running, press Ctrl+C to stop ---")

	// Start server in background
	go func() {
		if err := srv.ListenAndServe(); err != nil {
			log.Printf("Server error: %v", err)
		}
	}()

	// Wait for shutdown signal
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	log.Printf("Shutting down OPC UA server...")
	srv.Close()
	log.Printf("OPC UA server stopped.")
}

func ensurePKI() error {
	certPath := "./pki/server.crt"
	keyPath := "./pki/server.key"

	if _, err := os.Stat(certPath); err == nil {
		return nil // cert exists
	}

	if err := os.MkdirAll("./pki", 0755); err != nil {
		return err
	}

	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return err
	}

	// Get all local IPs for SAN
	var ips []net.IP
	addrs, _ := net.InterfaceAddrs()
	for _, addr := range addrs {
		if ipnet, ok := addr.(*net.IPNet); ok {
			ips = append(ips, ipnet.IP)
		}
	}

	serialNumber, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	host, _ := os.Hostname()

	template := x509.Certificate{
		SerialNumber: serialNumber,
		Subject: pkix.Name{
			CommonName:   fmt.Sprintf("IIoT OPC UA Server@%s", host),
			Organization: []string{"IIoT POC"},
		},
		URIs:                  nil,
		NotBefore:             time.Now().Add(-1 * time.Hour),
		NotAfter:              time.Now().Add(365 * 24 * time.Hour),
		KeyUsage:              x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment | x509.KeyUsageDataEncipherment | x509.KeyUsageCertSign,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth, x509.ExtKeyUsageClientAuth},
		BasicConstraintsValid: true,
		DNSNames:              []string{host, "localhost", hostname},
		IPAddresses:           ips,
	}

	certDER, err := x509.CreateCertificate(rand.Reader, &template, &template, &key.PublicKey, key)
	if err != nil {
		return err
	}

	certFile, err := os.Create(certPath)
	if err != nil {
		return err
	}
	pem.Encode(certFile, &pem.Block{Type: "CERTIFICATE", Bytes: certDER})
	certFile.Close()

	abs, _ := filepath.Abs(certPath)
	log.Printf("Created self-signed certificate: %s", abs)

	keyFile, err := os.Create(keyPath)
	if err != nil {
		return err
	}
	pem.Encode(keyFile, &pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)})
	keyFile.Close()

	return nil
}
