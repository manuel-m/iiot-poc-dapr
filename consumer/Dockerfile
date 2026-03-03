FROM golang:1.24-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /consumer .

FROM alpine:3.19
COPY --from=builder /consumer /consumer
EXPOSE 3001
CMD ["/consumer"]
