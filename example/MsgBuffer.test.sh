#!/bin/bash

# 1. Validación y Configuración de parámetros
if [ -z "$1" ]; then
  echo "❌ Error: Debes proporcionar la URL del webhook."
  echo "Uso: $0 <URL_DEL_WEBHOOK>"
  exit 1
fi

WEBHOOK_URL="$1"
SLEEP_TIME=1
SESSION_KEY="chat_simulado_$(date +%s)"

# 2. Lista de mensajes específicos
MESSAGES=(
    "Hi!"
    "How are you?"
    "What's up?"
    "Let's meet."
    "Bye!"
)

MSG_COUNT=${#MESSAGES[@]}

echo "🚀 Iniciando envío de $MSG_COUNT mensajes específicos..."
echo "🔗 URL: $WEBHOOK_URL"
echo "🔑 Session: $SESSION_KEY"
echo "---------------------------------------------------"

# 3. Bucle para recorrer el array de mensajes
for (( i=0; i<$MSG_COUNT; i++ ))
do
  CURRENT_MSG="${MESSAGES[$i]}"
  HUMAN_INDEX=$((i+1))

  curl -s -X POST "$WEBHOOK_URL" \
    -H "Content-Type: application/json" \
    -d "{
      \"data\": {
        \"key\": \"$SESSION_KEY\",
        \"message\": \"$CURRENT_MSG\"
      }
    }"

  echo "✉️ [$HUMAN_INDEX/$MSG_COUNT] Enviado: \"$CURRENT_MSG\""
  
  sleep "$SLEEP_TIME"
done

echo "---------------------------------------------------"
echo "✅ Proceso finalizado. Se enviaron todos los mensajes."