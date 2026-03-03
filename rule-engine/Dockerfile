FROM golang:1.24-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /rule-engine .
RUN CGO_ENABLED=0 go build -o /seed ./seed

FROM alpine:3.19
COPY --from=builder /rule-engine /rule-engine
COPY --from=builder /seed /seed
EXPOSE 3003
CMD ["/rule-engine"]
