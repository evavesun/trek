#!/usr/bin/env python3
"""Keep existing guide pages and local illustrations accessible on the new site."""
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parent.parent / 'travel/web'
DESTINATION = ROOT / 'state/uploads/places/osaka-reference'
PREFIX = '/uploads/places/osaka-reference/'
DESTINATION.mkdir(parents=True, exist_ok=True)
shutil.copytree(SOURCE / 'assets', DESTINATION / 'assets', dirs_exist_ok=True)
for name in ('guide.html', 'reference.html'):
    content = (SOURCE / name).read_text()
    content = content.replace('/assets/', PREFIX + 'assets/')
    content = content.replace('/guide.html', PREFIX + 'guide.html')
    content = content.replace('/reference.html', PREFIX + 'reference.html')
    (DESTINATION / name).write_text(content)
print('已保存完整原站指南、參考頁與本機插圖。')
