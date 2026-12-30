FROM node:alpine3.22

WORKDIR /tmp

COPY . .

EXPOSE 3000/tcp

CMD ["node", "index.js"]
