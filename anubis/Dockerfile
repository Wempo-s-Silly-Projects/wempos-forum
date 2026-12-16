# SPDX-FileCopyrightText: 2026 ItsWempo
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Stock Anubis for Wempo's Forum: upstream's own image, unmodified
# (TecharoHQ/anubis, MIT, (c) 2025 Xe Iaso), pinned by version AND digest.
# To upgrade, change both, then refresh botPolicies.yaml (see its header).
FROM ghcr.io/techarohq/anubis:v1.29.0@sha256:cb7de96564da9b3f9de363af9f931ac7cb4cbc02243befc58387e31745b96e27

COPY botPolicies.yaml /etc/anubis/botPolicies.yaml

# Subrequest authentication mode (an empty target), as upstream documents it:
# https://anubis.techaro.lol/docs/admin/configuration/subrequest-auth
# The forum Worker (api/core/anubis.mjs) asks /api/check and proxies
# /.within.website/. The signing key and REDIRECT_DOMAINS are passed in when
# the Worker starts the container.
ENV TARGET=" " \
    POLICY_FNAME="/etc/anubis/botPolicies.yaml"
