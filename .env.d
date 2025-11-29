# LM Studio Local Server (usually port 1234)
# Pointing to the chat completions endpoint (OpenAI compatible)
LM_STUDIO_URL="http://localhost:1234/v1/chat/completions"

# The model identifier loaded in LM Studio
MODEL_ID="qwen/qwen3-vl-30b"

# Directories (Use absolute paths or relative to the script)
INPUT_DIR="./sample-images"
OUTPUT_DIR="./output_json"

# Performance settings
# Number of images to send in a single prompt context
BATCH_SIZE=10
