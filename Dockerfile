# authA - container image
# Build:   docker build -t autha .
# Run:     docker run -p 3000:3000 -v autha-data:/app/data -e PUBLIC_BASE_URL=https://your-domain.com autha
FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["node", "server.js"]
