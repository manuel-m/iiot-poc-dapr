FROM golang:1.24-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /opcua-gateway .

FROM alpine:3.19
COPY --from=builder /opcua-gateway /opcua-gateway
EXPOSE 3004
CMD ["/opcua-gateway"]
