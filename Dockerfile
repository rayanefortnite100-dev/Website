FROM node:18-alpine

RUN apk add --no-cache ffmpeg

WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .

ENV PORT=8080
ENV FFMPEG_PATH=ffmpeg

EXPOSE 8080

CMD ["npm", "start"]
