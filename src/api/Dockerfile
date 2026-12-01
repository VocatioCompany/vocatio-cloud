# Imagen de la API de Vocatio.
# Base pequeña con Node 20 (alpine = Linux mínimo, la imagen pesa menos).
FROM node:20-alpine

WORKDIR /app

# Primero solo las dependencias: si el código cambia pero package*.json no,
# Docker reutiliza esta capa y el build tarda segundos.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Después el código.
COPY scoring.js server.js ./

# App Service necesita saber en qué puerto escucha el contenedor (WEBSITES_PORT=8000).
ENV PORT=8000 NODE_ENV=production
EXPOSE 8000

# No ejecutar como root dentro del contenedor.
USER node

CMD ["node", "server.js"]
