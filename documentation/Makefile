# Copyright 2026 Nokia
# Licensed under the BSD 3-Clause License.
# SPDX-License-Identifier: BSD-3-Clause
#
# Documentation is built with Zensical (https://zensical.org), the successor to
# MkDocs / Material for MkDocs. We run it from the official container image so no
# local Python/Zensical install is needed - just Docker.

ZENSICAL_VER ?= latest
ZENSICAL_IMG = zensical/zensical:$(ZENSICAL_VER)
DOCKER_RUN   = docker run --rm -it -v $$(pwd):/docs $(ZENSICAL_IMG)
CLAB         = ../labs/rail-optimized/rail-optimized.clab.yml
ANNOTATIONS  = ../labs/rail-optimized/rail-optimized.clab.yml.annotations.json
LAB_ASSETS   = docs/assets/lab
CLAB_UI_VIEWER = clab-ui-viewer

.PHONY: sync-clab-ui-viewer
sync-clab-ui-viewer: ## Copy lab sources and rebuild clab-ui embed bundle
	mkdir -p $(LAB_ASSETS)
	cp $(CLAB) $(LAB_ASSETS)/rail-optimized.clab.yml
	cp $(ANNOTATIONS) $(LAB_ASSETS)/rail-optimized.clab.yml.annotations.json
	cd $(CLAB_UI_VIEWER) && npm ci && npm run build
	cp $(CLAB_UI_VIEWER)/zensical/clab-ui-zensical.js docs/assets/clab-ui-viewer/

.PHONY: serve
serve: sync-clab-ui-viewer ## Serve the docs locally with live reload on http://localhost:8000
	docker run --rm -it -p 8000:8000 -v $$(pwd):/docs $(ZENSICAL_IMG)

.PHONY: build
build: sync-clab-ui-viewer ## Build the static site into ./site
	$(DOCKER_RUN) build

.PHONY: pull
pull: ## Pull the latest Zensical image
	docker pull $(ZENSICAL_IMG)

.PHONY: clean
clean: ## Remove the generated site
	rm -rf site

.PHONY: help
help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'
