FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node db/ db/
COPY --chown=node:node lib/ lib/
COPY --chown=node:node middleware/ middleware/
COPY --chown=node:node routes/ routes/
COPY --chown=node:node public/ public/
COPY --chown=node:node scripts/ scripts/
COPY --chown=node:node ops/verify.js ops/verify.js
COPY --chown=node:node server.js ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=8s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3000/health/ready',{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server.js"]
