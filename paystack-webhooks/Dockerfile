FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY migrations ./migrations
# Run as a non-root user. Node 22 runs the TypeScript sources directly (type stripping).
USER node
EXPOSE 3000
# CMD, not ENTRYPOINT, so the pre-deploy command (`npm run migrate`, run with /bin/sh) replaces it cleanly.
CMD ["node", "src/server.ts"]
