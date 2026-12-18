FROM nvidia/cuda:12.3.2-cudnn9-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/models/hf \
    WHISPER_MODEL_DIR=/models/whisper

WORKDIR /app

RUN apt-get update -y && \
    apt-get install -y --no-install-recommends \
      python3 \
      python3-pip \
      ffmpeg \
      ca-certificates && \
    rm -rf /var/lib/apt/lists/*

RUN python3 -m pip install --no-cache-dir --upgrade pip

COPY requirements.txt /app/requirements.txt
RUN python3 -m pip install --no-cache-dir -r /app/requirements.txt

# Pre-download the Whisper model and Silero VAD ONNX weights at image build time
# so cold starts on Cloud Run L4 GPU do not waste billable GPU seconds downloading weights.
ARG WHISPER_MODEL=large-v3-turbo
ENV WHISPER_MODEL=${WHISPER_MODEL}

RUN mkdir -p "${WHISPER_MODEL_DIR}" "${HF_HOME}" && \
    python3 -c "import os; from faster_whisper import WhisperModel; from faster_whisper.vad import get_vad_model; WhisperModel(os.environ['WHISPER_MODEL'], device='cpu', compute_type='int8', download_root=os.environ['WHISPER_MODEL_DIR']); get_vad_model()"

COPY transcribe.py /app/transcribe.py

ENTRYPOINT ["python3", "/app/transcribe.py"]
