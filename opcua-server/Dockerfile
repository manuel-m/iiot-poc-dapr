FROM golang:1.24-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /opcua-server .

FROM alpine:3.19
COPY --from=builder /opcua-server /opcua-server
COPY machines.json /app/machines.json
EXPOSE 4840
ENV MACHINES_FILE=/app/machines.json
CMD ["/opcua-server"]
