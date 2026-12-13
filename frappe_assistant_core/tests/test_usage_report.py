# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The heartbeat's marketplace section: pack use by pack key, the site's own use as totals only."""

import json
from unittest.mock import patch

import frappe
from frappe.utils import add_days, getdate, nowdate

from frappe_assistant_core.marketplace import install, usage_report
from frappe_assistant_core.marketplace.local_copy import make_local_copy
from frappe_assistant_core.marketplace.usage import flush_usage_counts, record_use
from frappe_assistant_core.marketplace.usage_report import marketplace_section, repo_key
from frappe_assistant_core.tests.base_test import discard_buffered_usage_counts
from frappe_assistant_core.tests.test_fac_page import _insert_shared_page
from frappe_assistant_core.tests.test_marketplace_install import MarketplaceInstallCase

DOCTYPE = "FAC Usage Count"
INSTALLED = "FAC Installed Pack"


def _insert_count(
    day: str, kind: str, item_doctype: str, item_name: str, user: str, count: int, ignore_links=False
) -> None:
    frappe.get_doc(
        {
            "doctype": DOCTYPE,
            "day": day,
            "kind": kind,
            "item_doctype": item_doctype,
            "item_name": item_name,
            "user": user,
            "count": count,
        }
    ).insert(ignore_permissions=True, ignore_links=ignore_links)


class TestMarketplaceSection(MarketplaceInstallCase):
    @classmethod
    def setUpClass(cls):
        # creating the table is DDL, which commits: it must run before the class transaction opens
        frappe.reload_doc("assistant_core", "doctype", "fac_usage_count")
        super().setUpClass()

    def setUp(self):
        super().setUp()
        frappe.db.delete(DOCTYPE)
        discard_buffered_usage_counts()
        # The dev database keeps packs installed by earlier runs; each test sees only its own.
        frappe.db.delete("FAC Installed Pack Item", {"parenttype": INSTALLED})
        frappe.db.delete(INSTALLED)
        self.other_user = self.make_throwaway_user("usage-report")

    def pack_key(self) -> str:
        return f"{self.added_url.removeprefix('https://').lower()}#ops-basics"

    def test_pack_item_use_grouped_under_pack(self):
        self.install(roles=["System Manager"])
        record_use("page_open", "FAC Page", self.page().name, user="Administrator")
        record_use("page_open", "FAC Page", self.page().name, user=self.other_user)
        record_use("skill_read", "FAC Skill", self.skill().name, user=self.other_user)

        day = marketplace_section()["days"][0]

        self.assertEqual(day["day"], nowdate())
        self.assertEqual(
            day["packs"], {self.pack_key(): {"page_open": 2, "skill_read": 1, "prompt_use": 0, "users": 2}}
        )
        self.assertNotIn("own", day)

    def test_local_copy_counts_under_original_pack(self):
        self.install(roles=["System Manager"])
        copy = make_local_copy("FAC Skill", self.skill().name)
        record_use("skill_read", "FAC Skill", copy, user="Administrator")

        day = marketplace_section()["days"][0]

        self.assertEqual(
            day["packs"], {self.pack_key(): {"page_open": 0, "skill_read": 1, "prompt_use": 0, "users": 1}}
        )
        self.assertNotIn("own", day)

    def test_uninstalled_pack_copy_counts_as_own(self):
        installed = self.install(roles=["System Manager"])
        copy = make_local_copy("FAC Skill", self.skill().name)
        install.uninstall_pack(installed)
        record_use("skill_read", "FAC Skill", copy, user="Administrator")

        section = marketplace_section()

        self.assertEqual(section["packs"], [])
        day = section["days"][0]
        self.assertEqual(day["packs"], {})
        self.assertEqual(day["own"], {"page_open": 0, "skill_read": 1, "prompt_use": 0, "users": 1})

    def test_pack_use_stays_with_the_pack_after_uninstall(self):
        installed = self.install(roles=["System Manager"])
        copy = make_local_copy("FAC Skill", self.skill().name)
        yesterday = add_days(nowdate(), -1)
        # production reaches yesterday's counts by a page open the day before, flushed by the cron
        with patch("frappe_assistant_core.marketplace.usage.nowdate", autospec=True, return_value=yesterday):
            record_use("page_open", "FAC Page", self.page().name, user="Administrator")
            flush_usage_counts()
        install.uninstall_pack(installed)
        record_use("skill_read", "FAC Skill", copy, user="Administrator")

        section = marketplace_section()

        self.assertEqual(section["packs"], [])
        today, earlier = section["days"]
        self.assertEqual(earlier["day"], yesterday)
        self.assertEqual(
            earlier["packs"],
            {self.pack_key(): {"page_open": 1, "skill_read": 0, "prompt_use": 0, "users": 1}},
        )
        self.assertNotIn("own", earlier)
        self.assertEqual(today["packs"], {})
        self.assertEqual(today["own"], {"page_open": 0, "skill_read": 1, "prompt_use": 0, "users": 1})

    def test_a_counted_use_keeps_the_pack_it_was_credited_to(self):
        installed = self.install(roles=["System Manager"])
        copy = make_local_copy("FAC Skill", self.skill().name)
        record_use("skill_read", "FAC Skill", copy, user="Administrator")
        flush_usage_counts()
        install.uninstall_pack(installed)
        record_use("skill_read", "FAC Skill", copy, user="Administrator")
        flush_usage_counts()

        rows = frappe.get_all(DOCTYPE, filters={"item_name": copy}, fields=["count", "pack_key"])

        self.assertEqual([(row.count, row.pack_key) for row in rows], [(2, self.pack_key())])

    def test_use_of_an_installed_pack_past_the_cap_is_dropped(self):
        self.install(roles=["System Manager"])
        record_use("page_open", "FAC Page", self.page().name, user="Administrator")

        # a cap of 0 stands in for a site with 50 more recently installed packs than this one
        with patch.object(usage_report, "MAX_PACKS", 0):
            section = marketplace_section()

        self.assertEqual(section["packs"], [])
        self.assertEqual(section["days"][0]["packs"], {})
        self.assertNotIn("own", section["days"][0])

    def test_own_items_sent_as_totals_only(self):
        page = _insert_shared_page(title="Margin Secrets Board")
        slug = frappe.db.get_value("FAC Page", page, "slug")
        record_use("page_open", "FAC Page", page, user="Administrator")
        record_use("page_open", "FAC Page", page, user=self.other_user)
        record_use("prompt_use", "Prompt Template", "acme-private-prompt", user="Administrator")

        section = marketplace_section()

        self.assertEqual(
            section["days"][0]["own"], {"page_open": 2, "skill_read": 0, "prompt_use": 1, "users": 2}
        )
        serialised = json.dumps(section)
        for secret in (page, slug, "Margin Secrets Board", "acme-private-prompt"):
            self.assertNotIn(secret, serialised)

    def test_empty_site_still_reports(self):
        self.assertEqual(marketplace_section(), {"packs": [], "days": []})

    def test_window_is_seven_days(self):
        # production reaches these rows by uses on those days, kept for the 30-day retention
        _insert_count(add_days(nowdate(), -7), "page_open", "FAC Page", "p-old", "Administrator", 1)
        _insert_count(add_days(nowdate(), -6), "page_open", "FAC Page", "p-edge", "Administrator", 1)

        days = [day["day"] for day in marketplace_section()["days"]]

        self.assertEqual(days, [add_days(nowdate(), -6)])

    def test_days_newest_first_and_turns_only_in_surfaces(self):
        # production reaches yesterday's row by a turn from the phone browser that day
        _insert_count(add_days(nowdate(), -1), "turn", "", "phone_browser", self.other_user, 2)
        record_use("turn", None, "desktop_browser", user="Administrator")
        record_use("turn", None, "mobile_app", user="Administrator")

        days = marketplace_section()["days"]

        self.assertEqual([day["day"] for day in days], [nowdate(), add_days(nowdate(), -1)])
        self.assertEqual(days[0]["surfaces"], {"Administrator": {"desktop_browser": 1, "mobile_app": 1}})
        self.assertEqual(days[1]["surfaces"], {self.other_user: {"phone_browser": 2}})
        self.assertEqual(days[0]["packs"], {})
        self.assertNotIn("own", days[0])

    def test_surfaces_capped_at_200_most_active(self):
        for i in range(210):
            # production reaches these counts by i + 1 turns from each of 210 users in one day;
            # the flush writes without link checks, so the User rows need not exist here either
            user = f"u{i:03d}@example.com"
            _insert_count(nowdate(), "turn", "", "desktop_browser", user, i + 1, ignore_links=True)

        surfaces = marketplace_section()["days"][0]["surfaces"]

        self.assertEqual(len(surfaces), 200)
        self.assertEqual(set(surfaces), {f"u{i:03d}@example.com" for i in range(10, 210)})

    def test_repo_normalised(self):
        self.assertEqual(
            repo_key("https://user:tok@GitHub.com/Acme/fac-packs.git/"), "github.com/acme/fac-packs"
        )
        self.assertEqual(repo_key("https://gitlab.com/acme/fac-packs"), "gitlab.com/acme/fac-packs")

    def test_packs_list_fields(self):
        installed = self.install(roles=["System Manager"])
        # The admin deletes the installed page in Desk; the next update records the opt-out.
        frappe.delete_doc("FAC Page", self.slug)
        self.resync(self.pack_files(version="1.1.0", skill_body="New body"), commit="c2")
        install.update_pack(installed)

        packs = marketplace_section()["packs"]

        installed_on = getdate(frappe.db.get_value(INSTALLED, installed, "installed_on")).isoformat()
        self.assertEqual(
            packs,
            [
                {
                    "repo": self.added_url.removeprefix("https://").lower(),
                    "pack_id": "ops-basics",
                    "version": "1.1.0",
                    "status": "Installed",
                    "installed_on": installed_on,
                    "items": 3,
                    "opted_out": 1,
                }
            ],
        )
