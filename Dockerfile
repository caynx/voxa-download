FROM oven/bun:1.2

WORKDIR /app

# Install dependencies (none at runtime beyond bun) - copy server source
COPY server ./server
COPY tsconfig.json ./

# Data directory (mount a volume here in production)
ENV ORBIT_DATA_DIR=/data
ENV PORT=8080
ENV HOST=0.0.0.0

RUN mkdir -p /data/uploads

EXPOSE 8080

CMD ["bun", "server/index.ts"]
