export function health(_req, res) {
  res.json({
    success: true,
    service: "PayNet Automation",
    status: "running",
    timestamp: new Date().toISOString(),
  });
}
