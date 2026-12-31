#!/usr/bin/env python3
"""Genera docs/index.html (la app propia) a partir de app/index.html (la página de Claude)."""
from pathlib import Path

raiz = Path(__file__).parent
html = (raiz / "app/index.html").read_text(encoding="utf-8")

cabeza = """<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' https://generativelanguage.googleapis.com https://api.openai.com https://api.anthropic.com; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#f5c518">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icono-192.png">
<title>"""
assert html.count("<title>") == 1 and html.count("<script>") == 1
html = html.replace("<title>", cabeza, 1).replace("<script>", '<script src="local.js"></script>\n<script>', 1)
(raiz / "docs/index.html").write_text(html, encoding="utf-8")
