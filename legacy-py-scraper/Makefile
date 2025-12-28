.PHONY: run lint format typecheck test check fix install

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

# Run tests
test:
	uv run pytest

# Check everything (for CI)
check:
	uv run ruff check
	uv run ruff format --check
	uv run mypy scrapers demo.py
	uv run pytest

# Fix all auto-fixable issues
fix:
	uv run ruff check --fix
	uv run ruff format

# Install dependencies
install:
	uv sync
