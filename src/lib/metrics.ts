import http from "http";
import { Request, Response, NextFunction } from "express";
import client from "prom-client";

export const register = new client.Registry();

client.collectDefaultMetrics({
  register,
  prefix: "chat_app_",
});

export const httpRequestsTotal = new client.Counter({
  name: "chat_app_http_requests_total",
  help: "Total number of HTTP requests",
  labelNames: ["method", "route", "status_code"] as const,
  registers: [register],
});

export const httpRequestDurationSeconds = new client.Histogram({
  name: "chat_app_http_request_duration_seconds",
  help: "Duration of HTTP requests in seconds",
  labelNames: ["method", "route", "status_code"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register],
});

export const socketConnectedClients = new client.Gauge({
  name: "chat_app_socketio_connected_clients",
  help: "Current number of connected Socket.io clients",
  registers: [register],
});

export const metricsMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const durationSec = Number(process.hrtime.bigint() - start) / 1e9;
    const route = req.route?.path
      ? `${req.baseUrl}${req.route.path}`
      : req.path.startsWith("/assets/")
        ? "/assets/*"
        : req.path;

    const labels = {
      method: req.method,
      route,
      status_code: String(res.statusCode),
    };

    httpRequestsTotal.inc(labels);
    httpRequestDurationSeconds.observe(labels, durationSec);
  });

  next();
};

export const startMetricsServer = (): void => {
  const metricsPort = Number(process.env.METRICS_PORT || 9091);

  const metricsServer = http.createServer(async (req, res) => {
    if (req.url === "/metrics" && req.method === "GET") {
      try {
        res.setHeader("Content-Type", register.contentType);
        res.end(await register.metrics());
      } catch {
        res.statusCode = 500;
        res.end("Error collecting metrics");
      }
      return;
    }
    res.statusCode = 404;
    res.end("Not Found");
  });

  metricsServer.listen(metricsPort, "0.0.0.0", () => {
    console.log(`Prometheus metrics server listening internally on PORT:${metricsPort}`);
  });
};
