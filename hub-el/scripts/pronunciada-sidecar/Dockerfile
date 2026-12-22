FROM python:3.11-slim

WORKDIR /app

# System library required by soundfile / libsndfile
RUN apt-get update \
    && apt-get install -y --no-install-recommends libsndfile1 curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

COPY server.py .

ENV PRONUNCIADA_HOST=0.0.0.0 \
    PRONUNCIADA_PORT=8001 \
    PRONUNCIADA_ALLOW_CONTAINER_BIND=true \
    PRONUNCIADA_CACHE=/var/cache/pronunciada

RUN mkdir -p /var/cache/pronunciada

EXPOSE 8001

HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD curl -fsS http://127.0.0.1:8001/health || exit 1

CMD ["python", "server.py"]
