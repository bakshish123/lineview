FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npx vite build

FROM golang:1.25-alpine AS server
WORKDIR /server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -ldflags="-s -w" -o /lineview .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /lineview /lineview
COPY --from=web /web/dist /www
ENV STATIC_DIR=/www PORT=8080
EXPOSE 8080
ENTRYPOINT ["/lineview"]
