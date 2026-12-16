FROM node:20-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY src ./src
RUN mkdir -p /app/auth_info /app/data && chown -R node:node /app
USER node
CMD ["npm", "start"]
