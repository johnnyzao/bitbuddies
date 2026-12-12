# syntax=docker/dockerfile:1
FROM node:24-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1 AS runtime
WORKDIR /app
COPY package.json package-lock.json LICENSE ./
COPY bitbuddies-frontend/package.json ./bitbuddies-frontend/package.json
RUN npm ci --omit=dev --no-audit --no-fund
COPY circuit/service.mjs circuit/protocol.mjs circuit/accounts.mjs circuit/geometry.mjs circuit/motion-core.mjs circuit/google.mjs circuit/mail.mjs circuit/web-host.mjs circuit/street-relay.mjs circuit/local-street-host.mjs ./circuit/
COPY circuit/world.mjs ./circuit/
COPY circuit/scene/ ./circuit/scene/
RUN mkdir -p /data && chown 1000:1000 /data
ENV BITBUDDIES_CIRCUIT_BIND=0.0.0.0 \
    BITBUDDIES_CIRCUIT_PORT=5916 \
    BITBUDDIES_CIRCUIT_ACCOUNTS=/data/accounts.json \
    BITBUDDIES_CIRCUIT_LEDGER=/data/account-addresses.json \
    BITBUDDIES_CIRCUIT_TLS_KEY=/data/tls/local-key.pem \
    BITBUDDIES_CIRCUIT_TLS_CERT=/data/tls/local-ca.pem
USER 1000:1000
EXPOSE 5916
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["node", "-e", "const https=require('node:https'),fs=require('node:fs');const req=https.get({hostname:'127.0.0.1',port:Number(process.env.BITBUDDIES_CIRCUIT_PORT||5916),path:'/health',ca:fs.readFileSync(process.env.BITBUDDIES_CIRCUIT_TLS_CERT),timeout:3000},res=>process.exit(res.statusCode===200?0:1));req.on('error',()=>process.exit(1));req.on('timeout',()=>{req.destroy();process.exit(1);});"]
ENTRYPOINT ["node", "/app/circuit/service.mjs"]
