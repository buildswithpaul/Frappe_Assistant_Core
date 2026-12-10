# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

import gzip
import io
import os
import tarfile
from unittest.mock import MagicMock, patch

from frappe_assistant_core.marketplace import fetch
from frappe_assistant_core.marketplace.fetch import FetchError, RepoAddress
from frappe_assistant_core.tests.base_test import BaseAssistantTest

TOP = "repo-abc123"
GITHUB = RepoAddress("github", "acme", "packs")
GITLAB = RepoAddress("gitlab", "acme", "packs")


def build_tar(members: dict[str, bytes], extra=None) -> bytes:
    """tar.gz bytes shaped like a codeload / gitlab archive; `extra` adds raw TarInfo members."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name, data in members.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        for info in extra or []:
            tar.addfile(info)
    return buf.getvalue()


def stream_response(payload: bytes, chunk=65536) -> MagicMock:
    resp = MagicMock()
    resp.iter_content.side_effect = lambda chunk_size=chunk: iter(
        payload[i : i + chunk_size] for i in range(0, len(payload), chunk_size)
    )
    return resp


def json_response(data) -> MagicMock:
    resp = MagicMock()
    resp.json.return_value = data
    return resp


class TestMarketplaceFetch(BaseAssistantTest):
    # Production gets these bytes from codeload.github.com / gitlab.com archive downloads;
    # the tests patch the single _get boundary and hand back the same tar.gz shape.
    def fetch_from(self, payload: bytes, wanted=lambda p: True, addr=GITHUB):
        with patch.object(fetch, "_get", autospec=True) as get:
            get.return_value = stream_response(payload)
            result = fetch.fetch_files(addr, "abc123", wanted)
        return result, get

    def test_reads_wanted_files_and_strips_top_folder(self):
        payload = build_tar(
            {
                f"{TOP}/fac-marketplace.json": b"{}",
                f"{TOP}/packs/a/pack.json": b"p",
                f"{TOP}/README.md": b"skip me",
            }
        )
        result, get = self.fetch_from(payload, lambda p: p != "README.md")
        self.assertEqual(result, {"fac-marketplace.json": b"{}", "packs/a/pack.json": b"p"})
        self.assertEqual(get.call_args.args[0], "https://codeload.github.com/acme/packs/tar.gz/abc123")
        self.assertTrue(get.call_args.kwargs.get("stream"))

    def test_gitlab_archive_url(self):
        _, get = self.fetch_from(build_tar({f"{TOP}/a.json": b"x"}), addr=GITLAB)
        self.assertEqual(
            get.call_args.args[0],
            "https://gitlab.com/acme/packs/-/archive/abc123/packs-abc123.tar.gz",
        )

    def test_rejects_symlink_member(self):
        link = tarfile.TarInfo(f"{TOP}/packs/link")
        link.type = tarfile.SYMTYPE
        link.linkname = "/etc/passwd"
        with self.assertRaisesRegex(FetchError, "link or special file"):
            # the link is not wanted, yet it still rejects the whole archive
            self.fetch_from(build_tar({f"{TOP}/a.json": b"x"}, [link]), lambda p: p == "a.json")

    def test_rejects_hardlink_member(self):
        link = tarfile.TarInfo(f"{TOP}/hard")
        link.type = tarfile.LNKTYPE
        link.linkname = f"{TOP}/a.json"
        with self.assertRaisesRegex(FetchError, "link or special file"):
            self.fetch_from(build_tar({f"{TOP}/a.json": b"x"}, [link]))

    def test_rejects_dotdot_member(self):
        with self.assertRaisesRegex(FetchError, "unsafe path"):
            self.fetch_from(build_tar({f"{TOP}/../evil.json": b"x"}), lambda p: False)

    def test_rejects_absolute_member(self):
        with self.assertRaisesRegex(FetchError, "unsafe path"):
            self.fetch_from(build_tar({"/etc/evil.json": b"x"}), lambda p: False)

    def test_rejects_archive_over_20mb(self):
        # a valid, incompressible tar.gz just past the cap: 22 random 1 MB members
        members = {f"{TOP}/f{i}.bin": os.urandom(1024 * 1024) for i in range(22)}
        payload = build_tar(members)
        self.assertGreater(len(payload), 20 * 1024 * 1024)
        with self.assertRaisesRegex(FetchError, "larger than 20 MB"):
            self.fetch_from(payload, lambda p: False)

    def test_rejects_huge_pax_header(self):
        # a PAX header is read whole by tarfile and is not a member, so only the decompressed
        # cap stops it; the zeros keep the gzip tiny
        info = tarfile.TarInfo(f"{TOP}/a.json")
        info.pax_headers = {"comment": "x" * 70_000_000}
        payload = build_tar({}, [info])
        self.assertLess(len(payload), 20 * 1024 * 1024)
        with self.assertRaisesRegex(FetchError, "once unpacked"):
            self.fetch_from(payload, lambda p: False)

    def test_rejects_too_many_files(self):
        members = {f"{TOP}/f{i}.txt": b"" for i in range(2001)}
        with self.assertRaisesRegex(FetchError, "more than 2000 files"):
            self.fetch_from(build_tar(members), lambda p: False)

    def test_accepts_exactly_2000_files(self):
        members = {f"{TOP}/f{i}.txt": b"" for i in range(2000)}
        result, _ = self.fetch_from(build_tar(members))
        self.assertEqual(len(result), 2000)

    def test_rejects_file_over_1mb(self):
        payload = build_tar({f"{TOP}/big.bin": b"\0" * (1024 * 1024 + 1)})
        with self.assertRaisesRegex(FetchError, "big.bin is larger than 1 MB"):
            self.fetch_from(payload)

    def test_rejects_corrupt_archive(self):
        with self.assertRaisesRegex(FetchError, "could not be read"):
            self.fetch_from(gzip.compress(b"not a tar file at all" * 100))

    def test_strips_nothing_but_the_top_folder(self):
        result, _ = self.fetch_from(build_tar({f"{TOP}/packs/x/skills/s.md": b"s"}))
        self.assertEqual(list(result), ["packs/x/skills/s.md"])

    def test_resolve_picks_highest_semver_tag(self):
        tags = [
            {"name": "v1.2.0", "commit": {"sha": "sha12"}},
            {"name": "v1.10.0", "commit": {"sha": "sha110"}},
            {"name": "nightly", "commit": {"sha": "shan"}},
        ]
        with patch.object(fetch, "_get", autospec=True) as get:
            get.return_value = json_response(tags)
            resolved = fetch.resolve_ref(GITHUB, None)
        self.assertEqual((resolved.commit, resolved.ref_name), ("sha110", "v1.10.0"))
        self.assertEqual(get.call_args.args[0], "https://api.github.com/repos/acme/packs/tags?per_page=100")

    def test_resolve_skips_prerelease_tags(self):
        tags = [
            {"name": "v1.0.0", "commit": {"sha": "rel"}},
            {"name": "v1.1.0rc1", "commit": {"sha": "rc"}},
            {"name": "v1.2.0.dev1", "commit": {"sha": "dev"}},
        ]
        with patch.object(fetch, "_get", autospec=True) as get:
            get.return_value = json_response(tags)
            resolved = fetch.resolve_ref(GITHUB, None)
        self.assertEqual(resolved.ref_name, "v1.0.0")

    def test_resolve_gitlab_tags_use_commit_id(self):
        tags = [{"name": "1.0.0", "commit": {"id": "gl1"}}]
        with patch.object(fetch, "_get", autospec=True) as get:
            get.return_value = json_response(tags)
            resolved = fetch.resolve_ref(GITLAB, None)
        self.assertEqual((resolved.commit, resolved.ref_name), ("gl1", "1.0.0"))
        self.assertEqual(
            get.call_args.args[0],
            "https://gitlab.com/api/v4/projects/acme%2Fpacks/repository/tags?per_page=100",
        )

    def test_resolve_falls_back_to_default_branch(self):
        responses = {
            "https://api.github.com/repos/acme/packs/tags?per_page=100": [],
            "https://api.github.com/repos/acme/packs": {"default_branch": "trunk"},
            "https://api.github.com/repos/acme/packs/commits/trunk": {"sha": "tip"},
        }
        with patch.object(fetch, "_get", autospec=True) as get:
            get.side_effect = lambda url, stream=False: json_response(responses[url])
            resolved = fetch.resolve_ref(GITHUB, None)
        self.assertEqual((resolved.commit, resolved.ref_name), ("tip", "trunk"))

    def test_resolve_explicit_ref(self):
        with patch.object(fetch, "_get", autospec=True) as get:
            get.return_value = json_response({"sha": "pinned"})
            resolved = fetch.resolve_ref(GITHUB, "v2")
        self.assertEqual((resolved.commit, resolved.ref_name), ("pinned", "v2"))
        self.assertEqual(get.call_args.args[0], "https://api.github.com/repos/acme/packs/commits/v2")

    def test_resolve_explicit_ref_gitlab(self):
        with patch.object(fetch, "_get", autospec=True) as get:
            get.return_value = json_response({"id": "glpinned"})
            resolved = fetch.resolve_ref(GITLAB, "main")
        self.assertEqual(resolved.commit, "glpinned")

    def test_parse_url_accepts_github_and_gitlab(self):
        self.assertEqual(
            fetch.parse_url("https://github.com/FAC-Suite/fac-marketplace"),
            RepoAddress("github", "FAC-Suite", "fac-marketplace"),
        )
        self.assertEqual(fetch.parse_url("https://gitlab.com/a/b.git/"), RepoAddress("gitlab", "a", "b"))

    def test_parse_url_refuses_other_hosts(self):
        for url in ("https://bitbucket.org/a/b", "http://github.com/a/b", "https://github.com/a"):
            with self.assertRaises(FetchError, msg=url):
                fetch.parse_url(url)

    def test_http_error_becomes_fetch_error(self):
        import requests

        with patch.object(fetch.requests, "get", autospec=True) as get:
            get.side_effect = requests.Timeout("slow")
            with self.assertRaises(FetchError):
                fetch._get("https://api.github.com/x")
        with patch.object(fetch.requests, "get", autospec=True) as get:
            get.return_value = MagicMock(status_code=403)
            with self.assertRaises(FetchError):
                fetch._get("https://api.github.com/x")
