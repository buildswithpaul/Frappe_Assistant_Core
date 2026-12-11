# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Download a marketplace repo over HTTPS without a git binary.

Archives are untrusted: they are read in memory, never extracted to disk, and any link,
absolute path or `..` segment rejects the whole archive.
"""

import gzip
import io
import re
import tarfile
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from urllib.parse import quote, urlparse

import requests
from frappe import _
from packaging.version import InvalidVersion, Version

REQUEST_TIMEOUT = 20
MAX_ARCHIVE_BYTES = 20 * 1024 * 1024
MAX_FILES = 2000
MAX_FILE_BYTES = 1024 * 1024
MAX_TOTAL_BYTES = 64 * 1024 * 1024
CHUNK_BYTES = 64 * 1024
FULL_SHA = re.compile(r"[0-9a-fA-F]{40}")
MAX_TAG_HOPS = 5

HOSTS = ("github", "gitlab")
HOST_DOMAINS = {"github.com": "github", "gitlab.com": "gitlab"}
GITHUB_API = "https://api.github.com"
GITLAB_API = "https://gitlab.com/api/v4"


class FetchError(Exception):
    """Carries a user-readable message."""


class RefNotFound(FetchError):
    """The host answered 404: no such repository, branch, tag or commit."""


@dataclass(frozen=True)
class RepoAddress:
    host: Literal["github", "gitlab"]
    owner: str
    name: str


@dataclass(frozen=True)
class ResolvedRef:
    commit: str
    ref_name: str


def parse_url(url: str) -> RepoAddress:
    parsed = urlparse((url or "").strip())
    host = HOST_DOMAINS.get(parsed.netloc.lower())
    if parsed.scheme != "https" or not host:
        raise FetchError(_("Only https://github.com and https://gitlab.com repositories are supported."))
    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) != 2:
        raise FetchError(_("The repository URL must look like https://{0}/owner/name.").format(parsed.netloc))
    owner, name = parts[0], parts[1].removesuffix(".git")
    if not owner or not name:
        raise FetchError(_("The repository URL must look like https://{0}/owner/name.").format(parsed.netloc))
    return RepoAddress(host, owner, name)


def canonical_url(url: str) -> str:
    """The one spelling of a repo URL, built from what parse_url accepts."""
    addr = parse_url(url)
    domain = {host: domain for domain, host in HOST_DOMAINS.items()}[addr.host]
    return f"https://{domain}/{addr.owner}/{addr.name}".lower()


def _get(url: str, stream: bool = False) -> requests.Response:
    headers = {"Accept": "application/vnd.github+json"} if url.startswith(GITHUB_API) else {}
    try:
        response = requests.get(url, headers=headers, timeout=REQUEST_TIMEOUT, stream=stream)
    except requests.RequestException:
        raise FetchError(_("Could not reach the repository host. Try again later.")) from None
    if response.status_code == 404:
        raise RefNotFound(_("Repository, branch or tag not found. Check the URL and ref."))
    if response.status_code in (403, 429):
        raise FetchError(_("The repository host refused the request (rate limit or private repository)."))
    if response.status_code >= 400:
        raise FetchError(_("The repository host returned an error ({0}).").format(response.status_code))
    return response


def _get_json(url: str):
    try:
        return _get(url).json()
    except ValueError:
        raise FetchError(_("The repository host returned an unreadable response.")) from None


def _api(addr: RepoAddress) -> str:
    if addr.host == "github":
        return f"{GITHUB_API}/repos/{addr.owner}/{addr.name}"
    return f"{GITLAB_API}/projects/{quote(f'{addr.owner}/{addr.name}', safe='')}"


def _commit_sha(addr: RepoAddress, commit: dict) -> str:
    return commit["sha" if addr.host == "github" else "id"]


def _github_commit_for_ref(base: str, ref: str) -> str:
    # GitHub throttles anonymous calls to /commits/{ref}, so a branch or tag is read from /git/ref,
    # and /commits is asked only for what that cannot answer: an abbreviated commit SHA.
    if FULL_SHA.fullmatch(ref):
        return ref.lower()
    for kind in ("heads", "tags"):
        try:
            target = _get_json(f"{base}/git/ref/{kind}/{quote(ref, safe='/')}")["object"]
        except RefNotFound:
            continue
        # An annotated tag points at a tag object, which points at the commit (or at another tag).
        for _hop in range(MAX_TAG_HOPS):
            if target["type"] != "tag":
                break
            target = _get_json(f"{base}/git/tags/{target['sha']}")["object"]
        if target["type"] == "commit":
            return target["sha"]
        raise FetchError(_("The ref {0} does not point at a commit.").format(ref))
    return _get_json(f"{base}/commits/{quote(ref, safe='/')}")["sha"]


def _commit_for_ref(addr: RepoAddress, ref: str) -> str:
    base = _api(addr)
    try:
        if addr.host == "github":
            return _github_commit_for_ref(base, ref)
        return _commit_sha(addr, _get_json(f"{base}/repository/commits/{quote(ref, safe='')}"))
    except (KeyError, TypeError):
        raise FetchError(_("The repository host returned an unreadable response.")) from None


def resolve_ref(addr: RepoAddress, ref: str | None) -> ResolvedRef:
    """An explicit ref wins; else the highest semver tag; else the default branch."""
    if ref:
        return ResolvedRef(_commit_for_ref(addr, ref), ref)

    base = _api(addr)
    tags_url = (
        f"{base}/tags?per_page=100" if addr.host == "github" else f"{base}/repository/tags?per_page=100"
    )
    best: tuple[Version, ResolvedRef] | None = None
    for tag in _get_json(tags_url):
        try:
            version = Version(tag["name"].removeprefix("v"))
            if version.is_prerelease or version.is_devrelease:
                continue
            resolved = ResolvedRef(_commit_sha(addr, tag["commit"]), tag["name"])
        except (InvalidVersion, KeyError, TypeError):
            continue
        if best is None or version > best[0]:
            best = (version, resolved)
    if best:
        return best[1]

    branch = _get_json(base).get("default_branch")
    if not branch:
        raise FetchError(_("The repository has no tags and no default branch."))
    return ResolvedRef(_commit_for_ref(addr, branch), branch)


def _archive_url(addr: RepoAddress, commit: str) -> str:
    if addr.host == "github":
        return f"https://codeload.github.com/{addr.owner}/{addr.name}/tar.gz/{commit}"
    return f"https://gitlab.com/{addr.owner}/{addr.name}/-/archive/{commit}/{addr.name}-{commit}.tar.gz"


def _download(url: str) -> bytes:
    response = _get(url, stream=True)
    buffer = io.BytesIO()
    for chunk in response.iter_content(chunk_size=CHUNK_BYTES):
        buffer.write(chunk)
        if buffer.tell() > MAX_ARCHIVE_BYTES:
            raise FetchError(
                _("The repository archive is larger than {0} MB.").format(MAX_ARCHIVE_BYTES // 1024 // 1024)
            )
    return buffer.getvalue()


class _CappedReader:
    """Read-only wrapper that fails once more than MAX_TOTAL_BYTES have been decompressed.

    tarfile reads PAX and GNU long-name headers fully into memory before any member limit
    applies, so the cap has to sit on the decompressed stream itself.
    """

    def __init__(self, raw):
        self._raw = raw
        self._total = 0

    def read(self, size: int = -1) -> bytes:
        data = self._raw.read(size)
        self._total += len(data)
        if self._total > MAX_TOTAL_BYTES:
            raise FetchError(
                _("The repository is larger than {0} MB once unpacked.").format(
                    MAX_TOTAL_BYTES // 1024 // 1024
                )
            )
        return data


def _relative_path(name: str) -> str | None:
    """Path below the archive's top folder; None for the top folder entry itself."""
    segments = name.replace("\\", "/").split("/")
    if name.startswith(("/", "\\")) or ".." in segments:
        raise FetchError(
            _("The repository archive contains an unsafe path ({0}) and was rejected.").format(name)
        )
    parts = [s for s in segments[1:] if s not in ("", ".")]
    return "/".join(parts) or None


def fetch_files(addr: RepoAddress, commit: str, wanted: Callable[[str], bool]) -> dict[str, bytes]:
    """Return {repo-relative path: bytes} for the archive members `wanted` accepts."""
    payload = _download(_archive_url(addr, commit))
    files: dict[str, bytes] = {}
    regular_members = 0
    kept_bytes = 0
    try:
        stream = _CappedReader(gzip.GzipFile(fileobj=io.BytesIO(payload)))
        with tarfile.open(fileobj=stream, mode="r|") as tar:
            for member in tar:
                path = _relative_path(member.name)
                if member.isdir():
                    continue
                if not member.isreg():
                    raise FetchError(
                        _(
                            "The repository archive contains a link or special file ({0}) and was rejected."
                        ).format(member.name)
                    )
                regular_members += 1
                if regular_members > MAX_FILES:
                    raise FetchError(_("The repository has more than {0} files.").format(MAX_FILES))
                if member.size > MAX_FILE_BYTES:
                    raise FetchError(_("The file {0} is larger than 1 MB.").format(path or member.name))
                if path and wanted(path):
                    kept_bytes += member.size
                    if kept_bytes > MAX_TOTAL_BYTES:
                        raise FetchError(_("The selected files are larger than 64 MB in total."))
                    files[path] = tar.extractfile(member).read()
    except (tarfile.TarError, EOFError, OSError, zlib.error):
        raise FetchError(_("The repository archive could not be read.")) from None
    return files
