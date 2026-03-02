# Makefile pour IIoT Docker project

# Variables
COMPOSE=docker compose

# -------------------------------------------------
# Build & Up
# -------------------------------------------------
.PHONY: build
build:
	$(COMPOSE) build --no-cache

.PHONY: up
up:
	$(COMPOSE) up -d

.PHONY: down
down:
	$(COMPOSE) down -v --remove-orphans

# -------------------------------------------------
# Reset complet (stop, remove volumes, rebuild, up)
# -------------------------------------------------
.PHONY: reset
reset: down build up
	@echo "Project reset complete. All containers rebuilt and running."


# -------------------------------------------------
# Status / health
# -------------------------------------------------
.PHONY: ps
ps:
	$(COMPOSE) ps

# -------------------------------------------------
# Debug NodeJS consumer
# -------------------------------------------------
.PHONY: debug
debug:
	$(COMPOSE) up -d --build consumer
	@echo "Node debugger listening on port 9229. Connect via Chrome DevTools."