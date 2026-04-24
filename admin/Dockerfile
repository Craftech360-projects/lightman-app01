FROM node:20-alpine

WORKDIR /app/admin

COPY admin/package.json admin/package-lock.json* ./

RUN npm ci

COPY admin/ ./

ENV VITE_HOST=0.0.0.0
ENV VITE_PORT=3402

EXPOSE 3402

CMD ["npm", "run", "dev"]
