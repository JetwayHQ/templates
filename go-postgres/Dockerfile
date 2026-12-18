# Build a static binary.
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .

# Small runtime image. Alpine rather than distroless: Jetway runs the
# pre-deploy command with /bin/sh, so the image needs a shell.
FROM alpine:3.23
RUN apk add --no-cache ca-certificates tzdata && adduser -D -H -u 10001 app
WORKDIR /app
COPY --from=build /out/server /app/server
USER app
EXPOSE 8080
# CMD, not ENTRYPOINT, so the pre-deploy command (/app/server migrate) replaces it cleanly.
CMD ["/app/server"]
