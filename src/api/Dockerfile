FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY scoring.js server.js ./

ENV PORT=8000 NODE_ENV=production
EXPOSE 8000

USER node

CMD ["node", "server.js"]
