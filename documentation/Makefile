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

# ---------------------------------------------------------------------------
# GitHub Pages
# ---------------------------------------------------------------------------
# `make publish` builds the site and commits it to the gh-pages branch, which
# GitHub Pages serves at the site_url in mkdocs.yml. It needs nothing beyond
# Docker and git: the commit is made in a throwaway git worktree, so your
# working tree and current branch are never touched.
#
# One-time setup: GitHub repo -> Settings -> Pages -> Source: "Deploy from a
# branch", branch gh-pages, folder / (root).

PAGES_BRANCH   ?= gh-pages
PAGES_REMOTE   ?= origin
PAGES_WORKTREE  = $(CURDIR)/.gh-pages

.PHONY: publish
publish: build ## Build the docs and publish them to the gh-pages branch
	@test -d site || { echo "no ./site directory - build failed?"; exit 1; }
	@rm -rf $(PAGES_WORKTREE)
	@git worktree prune
	@git fetch $(PAGES_REMOTE) $(PAGES_BRANCH) || true
	@if git rev-parse --verify --quiet $(PAGES_REMOTE)/$(PAGES_BRANCH) >/dev/null; then \
		echo "==> checking out existing $(PAGES_BRANCH)"; \
		git worktree add -B $(PAGES_BRANCH) $(PAGES_WORKTREE) $(PAGES_REMOTE)/$(PAGES_BRANCH); \
	else \
		echo "==> creating orphan branch $(PAGES_BRANCH)"; \
		git worktree add --detach $(PAGES_WORKTREE) && \
		git -C $(PAGES_WORKTREE) checkout --orphan $(PAGES_BRANCH); \
	fi
	@git -C $(PAGES_WORKTREE) rm -rqf --ignore-unmatch .
	@cp -R site/. $(PAGES_WORKTREE)/
	@touch $(PAGES_WORKTREE)/.nojekyll
	@git -C $(PAGES_WORKTREE) add -A
	@if git -C $(PAGES_WORKTREE) diff --cached --quiet; then \
		echo "==> site is unchanged, nothing to publish"; \
	else \
		git -C $(PAGES_WORKTREE) commit -q -m "docs: publish from $$(git rev-parse --short HEAD)" && \
		git -C $(PAGES_WORKTREE) push $(PAGES_REMOTE) $(PAGES_BRANCH) && \
		echo "==> published to $(PAGES_REMOTE)/$(PAGES_BRANCH)"; \
	fi
	@git worktree remove --force $(PAGES_WORKTREE)

.PHONY: clean
clean: ## Remove the generated site
	rm -rf site
	@rm -rf $(PAGES_WORKTREE)
	@git worktree prune

.PHONY: help
help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-22s\033[0m %s\n", $$1, $$2}'
