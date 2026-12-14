export function apiPort(value?: string) {
  const port = Number(value ?? 5180);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 5179)
    throw new Error("请为 ALTERA_API_PORT 选择与画布不同的有效端口");
  return port;
}
