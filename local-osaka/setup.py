#!/usr/bin/env python3
"""Create credentials once, without changing an existing local installation."""
import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent
env = ROOT / '.env.local'
if not env.exists():
    password = secrets.token_urlsafe(24)
    fd = os.open(env, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as stream:
        stream.write('ADMIN_EMAIL=eva@osaka.local\n')
        stream.write(f'ADMIN_PASSWORD={password}\n')
        stream.write(f'ENCRYPTION_KEY={secrets.token_hex(32)}\n')
    login = ROOT / 'LOGIN.txt'
    fd = os.open(login, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as stream:
        stream.write('TREK 大阪獨立站\nhttp://localhost:4180\n')
        stream.write(f'帳號：eva@osaka.local\n密碼：{password}\n')
        stream.write('此檔含本機登入資訊，請勿分享或加入 Git。\n')
for directory in ('state/data', 'state/uploads', 'snapshots'):
    (ROOT / directory).mkdir(parents=True, exist_ok=True)
print('本機設定已準備完成。初始登入資訊：local-osaka/LOGIN.txt；首次改密後請使用自己的新密碼。')
