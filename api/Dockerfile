FROM golang:1.24-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /api .

FROM alpine:3.19
COPY --from=builder /api /api
COPY machines.json /app/machines.json
EXPOSE 3002
CMD ["/api"]
