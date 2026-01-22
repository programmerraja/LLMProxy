const express = require("express");
const { createProxyMiddleware } = require("http-proxy-middleware");
const url = require("url");
const https = require("https");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const app = express();
const port = 3000;

const logsDir = path.join(__dirname, "logs");
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir);
}

function saveToFile(data) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `proxy-log-${timestamp}.json`;
  const filepath = path.join(logsDir, filename);

  fs.writeFileSync(filepath, JSON.stringify(data, null, 2));
}

// Serve static files for the dashboard
app.use("/dashboard", express.static(path.join(__dirname, "public")));

// API endpoint to get logs
app.get("/api/logs", async (req, res) => {
  try {
    const files = await fs.promises.readdir(logsDir);
    const jsonFiles = files.filter((file) => file.endsWith(".json"));

    const logs = await Promise.all(
      jsonFiles.map(async (file) => {
        try {
          const content = await fs.promises.readFile(
            path.join(logsDir, file),
            "utf8",
          );
          return JSON.parse(content);
        } catch (e) {
          return null;
        }
      }),
    );

    res.json(logs.filter((log) => log !== null));
  } catch (err) {
    console.error("Error reading logs:", err);
    res.status(500).json({ error: "Failed to read logs" });
  }
});

// app.use("/", (req, res, next) => {
//   const targetUrl = req.query.url;
//   console.log("➡️ Proxying request to:", `${targetUrl}`, req.path, req.body);

//   if (!targetUrl) {
//     return res.status(400).send("Missing url query parameter");
//   }

//   const proxyRequestPath = req.url.split("?url=")[0];
//   console.log("➡️ Proxying request to:", `${targetUrl}${proxyRequestPath}`);

//   const logData = {
//     timestamp: new Date().toISOString(),
//     request: {
//       method: req.method,
//       url: `${targetUrl}${proxyRequestPath}`,
//       headers: req.headers,
//       body: null,
//     },
//     response: {
//       status: null,
//       headers: null,
//       body: null,
//     },
//   };

//   createProxyMiddleware({
//     target: targetUrl,
//     changeOrigin: true,
//     secure: true,
//     followRedirects: true,
//     selfHandleResponse: true,
//     pathRewrite: (path, req) => {
//       const parsedTarget = url.parse(`${targetUrl}${proxyRequestPath}`);
//       return parsedTarget.path || "/";
//     },
//     on: {
//       proxyReq: (proxyReq, req, res) => {
//         // Capture request body - handle all data types
//         const requestChunks = [];
//         req.on("data", (chunk) => {
//           requestChunks.push(chunk);
//         });
//         req.on("end", () => {
//           if (requestChunks.length > 0) {
//             const requestBuffer = Buffer.concat(requestChunks);
//             const contentType = req.headers["content-type"] || "";

//             // Convert to appropriate string format based on content type
//             if (
//               contentType.includes("application/json") ||
//               contentType.includes("text/")
//             ) {
//               logData.request.body = JSON.parse(requestBuffer.toString("utf8"));
//             } else if (
//               contentType.includes("application/x-www-form-urlencoded")
//             ) {
//               logData.request.body = requestBuffer.toString("utf8");
//             } else {
//               // For binary data, convert to base64 or hex
//               logData.request.body = {
//                 type: "binary",
//                 encoding: "base64",
//                 data: requestBuffer.toString("base64"),
//                 size: requestBuffer.length,
//               };
//             }
//             // console.log('📩 Request body:', logData.request.body);
//           }
//         });
//       },
//       proxyRes: (proxyRes, req, res) => {
//         // Capture response data
//         logData.response.status = proxyRes.statusCode;
//         logData.response.headers = proxyRes.headers;

//         // Handle decompression manually
//         const zlib = require("zlib");
//         let responseBody = "";

//         // Check if response is gzipped
//         const isGzipped = proxyRes.headers["content-encoding"] === "gzip";
//         let stream = proxyRes;

//         if (isGzipped) {
//           stream = proxyRes.pipe(zlib.createGunzip());
//         }

//         // Collect response data
//         stream.on("data", (chunk) => {
//           responseBody += chunk.toString("utf8");
//         });

//         stream.on("end", () => {
//           // Parse JSON if it's JSON content
//           const contentType = proxyRes.headers["content-type"] || "";
//           if (contentType.includes("application/json") && responseBody) {
//             try {
//               logData.response.body = JSON.parse(responseBody);
//             } catch (e) {
//               logData.response.body = responseBody;
//             }
//           } else {
//             logData.response.body = responseBody;
//           }

//           res.statusCode = proxyRes.statusCode;
//           Object.keys(proxyRes.headers).forEach((key) => {
//             if (key !== "content-encoding" && key !== "transfer-encoding") {
//               res.setHeader(key, proxyRes.headers[key]);
//             }
//           });

//           res.end(responseBody);

//           saveToFile(logData);
//         });

//         stream.on("error", (err) => {
//           console.error("❌ Response stream error:", err.message);
//           res.status(500).send("Response processing error");
//         });
//       },
//     },
//     onError(err, req, res) {
//       console.error("❌ Proxy error:", err.message);
//       res.status(500).send("Proxy error: " + err.message);
//     },
//   })(req, res, next);
// });

app.use("/", (req, res, next) => {
  const targetUrl = req.query.url;
  if (!targetUrl) return res.status(400).send("Missing url query parameter");

  const proxyRequestPath = req.url.split("?url=")[0];
  const fullTargetUrl = `${targetUrl}${proxyRequestPath}`;

  console.log("➡️ Proxying request to:", `${targetUrl}`, req.path, req.body);

  console.log("➡️ Proxying request to:", `${targetUrl}${proxyRequestPath}`);

  const logData = {
    timestamp: new Date().toISOString(),
    request: {
      method: req.method,
      url: fullTargetUrl,
      headers: req.headers,
      body: null,
    },
    response: {
      status: null,
      headers: null,
      body: null, // final reconstructed response ONLY
    },
  };

  createProxyMiddleware({
    target: targetUrl,
    changeOrigin: true,
    secure: true,
    selfHandleResponse: true,

    pathRewrite: () => url.parse(fullTargetUrl).path || "/",

    on: {
      /* ---------- REQUEST LOGGING ---------- */
      proxyReq: (proxyReq, req) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          if (!chunks.length) return;
          const buf = Buffer.concat(chunks);
          const ct = req.headers["content-type"] || "";
          try {
            logData.request.body = ct.includes("application/json")
              ? JSON.parse(buf.toString())
              : buf.toString();
          } catch {
            logData.request.body = buf.toString();
          }
        });
      },

      /* ---------- RESPONSE HANDLING ---------- */
      proxyRes: (proxyRes, req, res) => {
        logData.response.status = proxyRes.statusCode;
        logData.response.headers = proxyRes.headers;

        const contentType = proxyRes.headers["content-type"] || "";
        const isSSE = contentType.includes("text/event-stream");
        const isGzip = proxyRes.headers["content-encoding"] === "gzip";

        let stream = proxyRes;
        if (isGzip) stream = proxyRes.pipe(zlib.createGunzip());

        // Forward headers
        Object.entries(proxyRes.headers).forEach(([k, v]) => {
          if (!["content-encoding", "transfer-encoding"].includes(k)) {
            res.setHeader(k, v);
          }
        });
        res.statusCode = proxyRes.statusCode;

        /* ========== SSE MODE ========== */
        if (isSSE) {
          res.setHeader("Content-Type", contentType);

          let buffer = "";
          let finalText = "";

          stream.on("data", (chunk) => {
            const text = chunk.toString("utf8");

            // 1️⃣ Stream to client immediately
            res.write(text);

            // 2️⃣ Accumulate silently for logging
            buffer += text;

            const frames = buffer.split("\n\n");
            buffer = frames.pop();

            for (const frame of frames) {
              for (const line of frame.split("\n")) {
                if (line.startsWith("data:")) {
                  try {
                    const payload = JSON.parse(line.slice(5).trim());
                    if (
                      payload?.type === "content_block_delta" &&
                      payload.delta?.type === "text_delta"
                    ) {
                      finalText += payload.delta.text;
                    }
                  } catch {
                    // ignore non-JSON lines
                  }
                }
              }
            }
          });

          stream.on("end", () => {
            logData.response.body = finalText;
            res.end();
            saveToFile(logData);
          });

          stream.on("error", (err) => {
            console.error("SSE error:", err.message);
            res.end();
          });

          return;
        }

        /* ========== NON-STREAMING MODE ========== */
        let body = "";
        stream.on("data", (chunk) => (body += chunk.toString("utf8")));

        stream.on("end", () => {
          try {
            logData.response.body = contentType.includes("application/json")
              ? JSON.parse(body)
              : body;
          } catch {
            logData.response.body = body;
          }

          res.end(body);
          saveToFile(logData);
        });
      },
    },
  })(req, res, next);
});

app.listen(port, () => {
  console.log(`🚀 Proxy server listening at http://localhost:${port}`);
});
