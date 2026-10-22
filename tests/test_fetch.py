"""Tests for fetch.py's tab merging.

The network call itself is not tested - it needs YouTube and browser cookies -
but merge_tabs() is pure, and it is where a mistake would quietly corrupt the
whole catalogue by losing or double-counting videos.
"""

import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from fetch import merge_tabs, snapshot_known_video_ids


def tab(*titles: str, epoch: int = 1000, channel: str = "Sripad K") -> dict[str, Any]:
    """A minimal yt-dlp payload for one channel tab."""
    return {
        "channel": channel,
        "channel_url": "https://www.youtube.com/@example",
        "webpage_url": "https://www.youtube.com/@example/streams",
        "epoch": epoch,
        "entries": [{"id": title.replace(" ", ""), "title": title} for title in titles],
    }


class MergeTabsTests(unittest.TestCase):
    def test_entries_are_tagged_with_their_tab_and_position(self):
        merged = merge_tabs({"streams": tab("a", "b"), "videos": tab("c")})
        self.assertEqual(
            [(e["title"], e["_source"], e["_source_position"]) for e in merged["entries"]],
            [("a", "streams", 1), ("b", "streams", 2), ("c", "videos", 1)],
        )

    def test_per_tab_counts_are_recorded(self):
        merged = merge_tabs({"streams": tab("a", "b"), "videos": tab("c")})
        self.assertEqual(merged["tabs"], {"streams": 2, "videos": 1})

    def test_tab_order_is_preserved(self):
        merged = merge_tabs({"streams": tab("a"), "videos": tab("b")})
        self.assertEqual([e["_source"] for e in merged["entries"]], ["streams", "videos"])

    def test_a_video_listed_on_two_tabs_is_kept_once(self):
        """A duplicate would be counted twice and appear twice in its series."""
        shared = tab("a", "shared")
        other = tab("shared", "b")
        merged = merge_tabs({"streams": shared, "videos": other})
        titles = [e["title"] for e in merged["entries"]]
        self.assertEqual(titles, ["a", "shared", "b"])
        self.assertEqual(merged["tabs"], {"streams": 2, "videos": 1},
                         "the counts must reflect what was kept, not what was fetched")

    def test_positions_stay_contiguous_after_a_duplicate_is_dropped(self):
        """Otherwise a gap in source_position would look like a lost video."""
        merged = merge_tabs({"streams": tab("dup"), "videos": tab("dup", "x", "y")})
        videos = [e for e in merged["entries"] if e["_source"] == "videos"]
        self.assertEqual([e["_source_position"] for e in videos], [1, 2])

    def test_scan_time_is_the_latest_across_the_tabs(self):
        """The scan finishes when its last request does, not its first."""
        merged = merge_tabs({"streams": tab("a", epoch=1000), "videos": tab("b", epoch=2000)})
        self.assertEqual(merged["epoch"], 2000)

    def test_an_empty_tab_is_harmless(self):
        merged = merge_tabs({"streams": tab("a"), "videos": tab()})
        self.assertEqual(merged["tabs"], {"streams": 1, "videos": 0})
        self.assertEqual(len(merged["entries"]), 1)

    def test_channel_metadata_is_carried_over(self):
        merged = merge_tabs({"streams": tab("a"), "videos": tab("b")})
        self.assertEqual(merged["channel"], "Sripad K")
        self.assertIn("channel_url", merged)


class SnapshotKnownVideoIdsTests(unittest.TestCase):
    """Captures "what was known before" from the file this run is about to replace."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)
        self.out_path = self.tmp_path / "known_video_ids.json"

    def test_no_previous_playlist_writes_an_empty_array(self):
        """First run ever: nothing to compare against, so everything will be new."""
        count = snapshot_known_video_ids(self.tmp_path / "absent.json", self.out_path)
        self.assertEqual(count, 0)
        self.assertEqual(json.loads(self.out_path.read_text(encoding="utf-8")), [])

    def test_a_previous_playlist_writes_its_ids_sorted(self):
        previous = self.tmp_path / "raw_playlist.json"
        previous.write_text(json.dumps({"entries": [{"id": "c"}, {"id": "a"}, {"id": "b"}]}),
                            encoding="utf-8")
        count = snapshot_known_video_ids(previous, self.out_path)
        self.assertEqual(count, 3)
        self.assertEqual(json.loads(self.out_path.read_text(encoding="utf-8")), ["a", "b", "c"])

    def test_a_corrupt_previous_playlist_writes_an_empty_array_rather_than_raising(self):
        previous = self.tmp_path / "raw_playlist.json"
        previous.write_text("{not json", encoding="utf-8")
        count = snapshot_known_video_ids(previous, self.out_path)
        self.assertEqual(count, 0)
        self.assertEqual(json.loads(self.out_path.read_text(encoding="utf-8")), [])

    def test_an_entry_missing_an_id_is_skipped_not_written_as_a_literal_none(self):
        previous = self.tmp_path / "raw_playlist.json"
        previous.write_text(json.dumps({"entries": [{"id": "a"}, {"title": "no id here"}]}),
                            encoding="utf-8")
        count = snapshot_known_video_ids(previous, self.out_path)
        self.assertEqual(count, 1)
        self.assertEqual(json.loads(self.out_path.read_text(encoding="utf-8")), ["a"])


if __name__ == "__main__":
    unittest.main()
