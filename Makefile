.PHONY: run lint format typecheck check fix install

# Run the demo
run:
	uv run python demo.py

# Check for linting issues
lint:
	uv run ruff check

# Format code
format:
	uv run ruff format

# Type check with mypy
typecheck:
	uv run mypy scrapers demo.py

# Check everything (for CI)
check:
	uv run ruff check
	uv run ruff format --check
	uv run mypy scrapers demo.py

# Fix all auto-fixable issues
fix:
	uv run ruff check --fix
	uv run ruff format

# Install dependencies
install:
	uv sync
