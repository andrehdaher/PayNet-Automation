import express from "express";
import { health } from "./controllers/healthController.js";
import healthRoutes from "./routes/healthRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));
app.get("/", health);
app.use("/api", healthRoutes);
app.use("/api", paymentRoutes);
app.use((_req, res) => res.status(404).json({ success: false, error: "NOT_FOUND" }));
app.use((err, _req, res, _next) => {
  const status = err.status === 400 || err.status === 413 ? err.status : 500;
  res.status(status).json({ success: false, error: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST" });
});
export default app;
