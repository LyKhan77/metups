FROM python:3.15-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_HTTP_TIMEOUT=180 UV_HTTP_RETRIES=6
RUN pip install uv \
 && apt-get update && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

# Extra ASR (faster-whisper) ikut secara bawaan agar PROVIDERS_MODE=real jalan di CPU; kosongkan untuk image tanpa ASR: --build-arg EXTRAS=
ARG EXTRAS="--extra asr"
WORKDIR /app
# Lapisan dependensi dulu agar rebuild cepat bila hanya kode yang berubah
COPY pyproject.toml uv.lock ./
# Cache unduhan uv dipertahankan antar build: menaikkan versi (pyproject.toml, uv.lock) membatalkan lapisan ini, dan tanpa cache semua roda (CUDA, torch) diunduh ulang.
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project $EXTRAS
COPY alembic.ini ./
COPY alembic ./alembic
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev $EXTRAS

ENV PATH="/app/.venv/bin:$PATH"
# Pustaka CUDA 12 dari extra `gpu` (cuBLAS, cuDNN 9) dicari CTranslate2 lewat jalur ini; tanpa extra itu jalur ini kosong dan tak berpengaruh.
ENV LD_LIBRARY_PATH="/app/.venv/lib/python3.12/site-packages/nvidia/cublas/lib:/app/.venv/lib/python3.12/site-packages/nvidia/cudnn/lib"
EXPOSE 8000
# Migrasi dijalankan sebelum API menerima permintaan
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn --factory metups.api.app:create_app --host 0.0.0.0 --port 8000"]
