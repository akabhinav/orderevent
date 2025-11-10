.PHONY: help install build start stop clean test docker-build docker-up docker-down

help: ## Show this help message
	@echo 'Usage: make [target]'
	@echo ''
	@echo 'Available targets:'
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z_-]+:.*?## / {printf "  %-15s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install dependencies
	npm install

build: ## Build TypeScript code
	npm run build

dev-gateway: ## Run API Gateway in development mode
	npm run dev:gateway

dev-order: ## Run Order Service in development mode
	npm run dev:order

dev-payment: ## Run Payment Service in development mode
	npm run dev:payment

dev-inventory: ## Run Inventory Service in development mode
	npm run dev:inventory

dev-shipping: ## Run Shipping Service in development mode
	npm run dev:shipping

dev-all: ## Run all services in development mode
	npm run start:all

docker-build: ## Build Docker images
	docker-compose build

docker-up: ## Start all services with Docker Compose
	docker-compose up -d

docker-down: ## Stop all services
	docker-compose down

docker-logs: ## View logs from all services
	docker-compose logs -f

docker-restart: ## Restart all services
	docker-compose restart

clean: ## Clean build artifacts
	rm -rf dist node_modules

test: ## Run tests
	npm test

lint: ## Run linter
	npm run lint

infra-up: ## Start infrastructure only (Kafka, Redis, PostgreSQL)
	docker-compose up -d zookeeper kafka redis postgres

infra-down: ## Stop infrastructure
	docker-compose down

logs-gateway: ## View API Gateway logs
	docker-compose logs -f api-gateway

logs-order: ## View Order Service logs
	docker-compose logs -f order-service

logs-payment: ## View Payment Service logs
	docker-compose logs -f payment-service

logs-inventory: ## View Inventory Service logs
	docker-compose logs -f inventory-service

logs-shipping: ## View Shipping Service logs
	docker-compose logs -f shipping-service
