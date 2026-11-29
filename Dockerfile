FROM node:20-alpine

WORKDIR /app

# Copy package files
COPY server1/package*.json ./server1/

# Install production dependencies
RUN cd server1 && npm ci --only=production

# Copy application code
COPY server1 ./server1
COPY database ./database
COPY frontend ./frontend
COPY certs ./certs

WORKDIR /app/server1

ENV NODE_ENV=production
ENV PORT=3001
ENV HTTPS_PORT=3443

EXPOSE 3001 3443

CMD ["node", "src/index.js"]

