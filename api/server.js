// api/server.js — Local Express wrapper for Vercel-style /api/*.js handlers
import express from "express";
import cors from "cors";
import dotenv from "dotenv";

import * as driversHandler from "./drivers.js";
import * as driverSalaryHandler from "./driversalary.js";
import * as driverTripsHandler from "./drivertrips.js";
import * as routesHandler from "./routes.js";
import * as sendNotiDriverHandler from "./sendnotidriver.js";
import * as driverPaymentHandler from "./driver-payment.js";

dotenv.config();

const app = express();
const PORT = process.env.API_PORT || 3001;

app.use(cors());
app.use(express.json({ limit: "8mb" }));

function adapt(handlerModule) {
  return async (req, res) => {
    const fn = handlerModule[req.method];
    if (typeof fn !== "function") {
      return res.status(405).json({ error: `Method ${req.method} not allowed` });
    }

    try {
      const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const webReq = new Request(fullUrl, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : JSON.stringify(req.body ?? {}),
      });

      const webRes = await fn(webReq);
      res.status(webRes.status || 200);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      const text = await webRes.text();
      res.send(text);
    } catch (err) {
      console.error("Local API error:", err);
      res.status(500).json({ error: err?.message || "Internal server error" });
    }
  };
}

app.all("/api/drivers", adapt(driversHandler));
app.all("/api/driversalary", adapt(driverSalaryHandler));
app.all("/api/drivertrips", adapt(driverTripsHandler));
app.all("/api/routes", adapt(routesHandler));
app.all("/api/sendnotidriver", adapt(sendNotiDriverHandler));
app.all("/api/driver-payment", adapt(driverPaymentHandler));

app.listen(PORT, () => {
  console.log(`TMP Travel local API server listening on http://localhost:${PORT}`);
});
