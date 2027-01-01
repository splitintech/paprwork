/** HTTP base URL for the local Gateway (REST routes like /api/app-agent/*). */
export function getGatewayHttpBase(): string {
  const desktopPort =
    typeof window !== "undefined" ? window.electronAPI?.env?.GATEWAY_PORT : undefined;
  if (desktopPort) {
    return `http://localhost:${desktopPort}`;
  }

  const host = import.meta.env.VITE_GATEWAY_HOST || "localhost";
  const port = import.meta.env.VITE_GATEWAY_PORT || "18789";
  return `http://${host}:${port}`;
}
