export function ConnectionStatus({ isConnected }) {
  return (
    <div className={`connection ${isConnected ? "connection--on" : "connection--off"}`}>
      <span className="connection__dot" />
      {isConnected ? "Connected (real-time)" : "Disconnected (reconnecting...)"}
    </div>
  );
}