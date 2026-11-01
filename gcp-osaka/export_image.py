#!/usr/bin/env python3
"""Export directly to gzip, checking space before creating any archive."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess


def export_image(image: str, output: Path) -> dict:
    output = output.absolute()
    output.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if output.exists():
        raise ValueError('Archive already exists; refusing to overwrite.')
    metadata = output.with_suffix(output.suffix + '.json')
    if metadata.exists():
        raise ValueError('Archive metadata already exists; refusing to overwrite.')
    info = json.loads(subprocess.check_output(['docker', 'image', 'inspect', image, '--format', '{{json .}}'], text=True))
    if info['Os'] != 'linux' or info['Architecture'] != 'amd64':
        raise ValueError('Compute Engine image must be linux/amd64.')
    free = shutil.disk_usage(output.parent).free
    minimum = max(4 * 1024**3, info['Size'] * 3)
    if free < minimum:
        raise ValueError(f'Not enough host disk space: need at least {minimum // 1024**2} MiB free before export.')
    temporary = output.with_suffix(output.suffix + '.partial')
    process = None
    created = False
    try:
        # stdout mode avoids Docker CLI's full-size temporary file used by -o.
        with temporary.open('xb') as raw:
            created = True
            os.chmod(temporary, 0o600)
            process = subprocess.Popen(['docker', 'image', 'save', image], stdout=subprocess.PIPE)
            with gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=1, mtime=0) as compressed:
                shutil.copyfileobj(process.stdout, compressed, length=1024**2)
            process.stdout.close()
            if process.wait() != 0:
                raise RuntimeError('Docker export failed; the partial archive will be removed.')
        with temporary.open('rb') as handle:
            digest = hashlib.file_digest(handle, 'sha256').hexdigest()
        temporary.rename(output)
        manifest = {'image': image, 'image_id': info['Id'], 'platform': 'linux/amd64', 'archive_bytes': output.stat().st_size, 'sha256': digest}
        with metadata.open('x') as handle:
            os.chmod(metadata, 0o600)
            json.dump(manifest, handle, indent=2)
            handle.write('\n')
        return manifest
    finally:
        if process is not None and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        if created and temporary.exists():
            temporary.unlink()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', default='trek-osaka:5.1.0-gcp')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parent / 'private/trek-osaka-amd64.tar.gz')
    args = parser.parse_args()
    manifest = export_image(args.image, args.output)
    print(f"AMD64 archive ready: {manifest['archive_bytes'] // 1024**2} MiB; SHA256={manifest['sha256']}")
