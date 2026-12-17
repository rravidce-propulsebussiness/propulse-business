"""Verify project videos retain their original frames and music."""
import importlib.util
import io
import os
from unittest import mock
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("video_processor",
    Path(__file__).parent / "worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


def stream_hash(path, media_type):
    result = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error",
        "-i", str(path), "-map", f"0:{media_type}:0",
        "-c", "copy", "-f", "hash", "-hash", "SHA256", "pipe:1"],
        check=True, capture_output=True, text=True, timeout=40)
    return result.stdout.strip()


class VideoPreservationTests(unittest.TestCase):
    def test_preserves_original_music_and_picture_bit_exact(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "source.mp4"
            out = Path(directory) / "output.mp4"
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error",
                "-y", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=12:duration=2",
                "-f", "lavfi", "-i", "sine=frequency=660:duration=2",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                "-shortest", str(src)], check=True, timeout=40)
            result = worker.transcode(src, out)
            self.assertEqual(result["video"], "unchanged")
            self.assertEqual(result["audio"], "original retained")
            self.assertEqual(stream_hash(src, "v"), stream_hash(out, "v"))
            self.assertEqual(stream_hash(src, "a"), stream_hash(out, "a"))
            thumbnail=Path(directory)/"thumbnail.jpg"
            duration=worker.generate_thumbnail(out, thumbnail)
            self.assertGreater(duration, 1.0)
            self.assertEqual(thumbnail.read_bytes()[:3], bytes([255,216,255]))
            self.assertGreater(thumbnail.stat().st_size, 1024)
            self.assertEqual(stream_hash(src, "v"), stream_hash(out, "v"),
                "Thumbnail extraction must not alter video frames")
            self.assertEqual(stream_hash(src, "a"), stream_hash(out, "a"),
                "Thumbnail extraction must not alter original audio")

    def test_without_audio_no_music_added(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "silent.mp4"
            out = Path(directory) / "output.mp4"
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error",
                "-y", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=12:duration=1",
                "-c:v", "libx264", "-pix_fmt", "yuv420p",
                str(src)], check=True, timeout=40)
            result = worker.transcode(src, out)
            self.assertEqual(result["audio"], "no source track")
            self.assertFalse(any(s["codec_type"] == "audio"
                for s in worker.probe_streams(out)["streams"]))

    def test_unsupported_codecs_are_converted_without_masking(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "source.webm"
            out = Path(directory) / "output.mp4"
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error",
                "-y", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=12:duration=1",
                "-f", "lavfi", "-i", "sine=frequency=400:duration=1",
                "-c:v", "libvpx", "-b:v", "400k", "-c:a", "libopus",
                "-shortest", str(src)], check=True, timeout=40)
            stats = worker.transcode(src, out)
            self.assertEqual(stats["video"], "browser encoded")
            self.assertEqual(stats["audio"], "original re-encoded")
            info = worker.probe_streams(out)
            self.assertEqual(next(s["codec_name"] for s in info["streams"]
                if s["codec_type"]=="video"), "h264")
            self.assertEqual(next(s["codec_name"] for s in info["streams"]
                if s["codec_type"]=="audio"), "aac")


def make_h264(path, size="640x480", duration=2, crf="10"):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error",
        "-y", "-f", "lavfi", "-i", f"testsrc2=size={size}:rate=24:duration={duration}",
        "-f", "lavfi", "-i", f"sine=frequency=660:duration={duration}",
        "-c:v", "libx264", "-crf", crf, "-pix_fmt", "yuv420p", "-c:a", "aac",
        "-shortest", str(path)], check=True, timeout=60)


def video_size(path):
    stream = next(s for s in worker.probe_streams(path)["streams"]
                  if s["codec_type"] == "video")
    return stream


class CompressionSwitchTests(unittest.TestCase):
    def test_switch_off_by_default_keeps_original(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "source.mp4"
            out = Path(directory) / "output.mp4"
            make_h264(src)
            stats = worker.transcode(src, out, dict(worker.DEFAULT_SETTINGS))
            self.assertFalse(worker.DEFAULT_SETTINGS["compress"])
            self.assertEqual(stats["video"], "unchanged")
            self.assertEqual(stream_hash(src, "v"), stream_hash(out, "v"))

    def test_switch_on_compresses_and_keeps_original_sound(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "source.mp4"
            out = Path(directory) / "output.mp4"
            # Near-lossless 1080p source, so a 720p "small" encode is clearly smaller.
            make_h264(src, size="1920x1080", duration=3, crf="4")
            settings = {"compress": True, "max_resolution": 720, "quality": "small"}
            stats = worker.transcode(src, out, settings)
            self.assertTrue(stats["video"].startswith("compressed to 720p"), stats)
            self.assertLess(out.stat().st_size, src.stat().st_size)
            stream = video_size(out)
            self.assertLessEqual(max(int(stream.get("width", 0)), int(stream.get("height", 0))), 1280)
            self.assertEqual(stream_hash(src, "a"), stream_hash(out, "a"),
                "Compression must keep the original AAC soundtrack")

    def test_switch_on_never_makes_a_small_video_bigger(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "source.mp4"
            out = Path(directory) / "output.mp4"
            make_h264(src, size="320x240", duration=2, crf="40")
            settings = {"compress": True, "max_resolution": 1440, "quality": "high"}
            stats = worker.transcode(src, out, settings)
            self.assertEqual(stats["video"], "unchanged (compression would not reduce size)")
            self.assertEqual(stream_hash(src, "v"), stream_hash(out, "v"))


class ThumbnailRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.client = mock.Mock()
        self.ref = worker.PREFIX + "business-project-thumbnails/7-3-" + "a"*32 + ".jpg"
        self.jpeg = b"\xff\xd8\xff" + b"\x01"*1100 + b"\xff\xd9"

    def response(self, data, size=None):
        body = io.BytesIO(data)
        self.client.get_object.return_value = {
            "ContentLength": len(data) if size is None else size, "Body": body,
        }
        return body

    def test_valid_thumbnail_is_read_and_closed(self):
        body = self.response(self.jpeg)
        self.assertTrue(worker.stored_thumbnail_valid(self.client, "bucket", self.ref, 7, 3))
        self.assertTrue(body.closed)

    def test_corrupt_oversized_and_truncated_thumbnails_require_repair(self):
        for data, size in [(b"x"*1100, None), (self.jpeg[:-2], None),
                           (self.jpeg, worker.THUMBNAIL_MAX_BYTES+1),
                           (self.jpeg, len(self.jpeg)+20)]:
            with self.subTest(size=size, length=len(data)):
                body = self.response(data, size)
                self.assertFalse(worker.stored_thumbnail_valid(self.client, "bucket", self.ref, 7, 3))
                self.assertTrue(body.closed)

    def test_wrong_project_reference_is_never_read(self):
        self.assertFalse(worker.stored_thumbnail_valid(self.client, "bucket", self.ref, 7, 4))
        self.client.get_object.assert_not_called()

    def test_missing_key_is_repairable_but_permission_error_is_not(self):
        self.client.get_object.side_effect = worker.ClientError(
            {"Error":{"Code":"NoSuchKey"}}, "GetObject")
        self.assertFalse(worker.stored_thumbnail_valid(self.client, "bucket", self.ref, 7, 3))
        self.client.get_object.side_effect = worker.ClientError(
            {"Error":{"Code":"AccessDenied"}}, "GetObject")
        with self.assertRaises(worker.ClientError):
            worker.stored_thumbnail_valid(self.client, "bucket", self.ref, 7, 3)

    def test_existing_corrupt_reference_is_replaced_with_compare_and_swap(self):
        source = worker.PREFIX + "business-projects/source.mp4"
        derivative = worker.PREFIX + "business-project-redacted/7-3-" + "b"*32 + ".mp4"
        connection = mock.MagicMock()
        select = mock.Mock()
        select.fetchall.return_value = [(3,source,derivative,7,self.ref,source)]
        update = mock.Mock()
        update.fetchone.return_value = (3,)
        connection.execute.side_effect = [select,update]
        with mock.patch.dict(os.environ, {"PRIVATE_OBJECT_STORAGE_BUCKET":"bucket"}), \
             mock.patch.object(worker, "stored_thumbnail_valid", side_effect=[False,True]), \
             mock.patch.object(worker, "generate_thumbnail", return_value=43.0):
            self.assertTrue(worker.backfill_existing_thumbnail(connection,self.client))
        self.client.download_file.assert_called_once()
        self.client.upload_file.assert_called_once()
        self.client.delete_object.assert_not_called()
        select_sql, select_params = connection.execute.call_args_list[0].args
        self.assertIn("video_redacted_url LIKE %s",select_sql)
        self.assertEqual(select_params,(worker.PREFIX+"business-project-redacted/%",
                                        worker.THUMBNAIL_CHECK_LIMIT))
        sql, params = connection.execute.call_args.args
        self.assertIn("video_thumbnail_url IS NOT DISTINCT FROM %s",sql)
        self.assertIn("video_thumbnail_source_url IS NOT DISTINCT FROM %s",sql)
        self.assertNotIn("video_reward_status",sql)
        self.assertEqual(params[-2:],(self.ref,source))
        self.assertNotEqual(params[0],self.ref)


@unittest.skipUnless(os.getenv("THUMBNAIL_TEST_DATABASE_URL"),
                     "Requires isolated PostgreSQL test database")
class ThumbnailPostgresIntegrationTests(unittest.TestCase):
    def test_recovery_executes_parameterized_queries_against_postgres(self):
        source = worker.PREFIX + "business-projects/source.mp4"
        derivative = worker.PREFIX + "business-project-redacted/7-3-" + "b"*32 + ".mp4"
        old = worker.PREFIX + "business-project-thumbnails/7-3-" + "a"*32 + ".jpg"
        client = mock.Mock()
        # Temp tables shadow the real table names only on this isolated connection.
        with worker.psycopg.connect(os.environ["THUMBNAIL_TEST_DATABASE_URL"],
                                    autocommit=True) as connection:
            connection.execute("""
                CREATE TEMP TABLE business_profiles (id integer PRIMARY KEY, user_id integer)
            """)
            connection.execute("""
                CREATE TEMP TABLE business_profile_projects (
                    id integer PRIMARY KEY, business_profile_id integer,
                    video_url text, video_redacted_url text, is_published boolean,
                    video_redaction_status text, video_redaction_source_url text,
                    video_thumbnail_url text, video_thumbnail_source_url text,
                    video_thumbnail_generated_at timestamptz, video_duration_seconds numeric,
                    video_reward_status text
                )
            """)
            connection.execute("INSERT INTO business_profiles VALUES (1,7)")
            connection.execute("""
                INSERT INTO business_profile_projects
                (id,business_profile_id,video_url,video_redacted_url,is_published,
                 video_redaction_status,video_redaction_source_url,video_thumbnail_url,
                 video_thumbnail_source_url,video_reward_status)
                VALUES (3,1,%s,%s,TRUE,'ready',%s,%s,%s,'approved'),
                       (4,1,%s,%s,FALSE,'ready',%s,%s,%s,'approved')
            """,(source,derivative,source,old,source,
                 source,derivative,source,old,source))
            with mock.patch.dict(os.environ, {"PRIVATE_OBJECT_STORAGE_BUCKET":"test-bucket"}), \
                 mock.patch.object(worker, "stored_thumbnail_valid", side_effect=[False,True]), \
                 mock.patch.object(worker, "generate_thumbnail", return_value=43.0):
                self.assertTrue(worker.backfill_existing_thumbnail(connection,client))
            rows=connection.execute("""
                SELECT id,video_thumbnail_url,video_redacted_url,video_reward_status,
                       video_duration_seconds
                FROM business_profile_projects ORDER BY id
            """).fetchall()
            self.assertNotEqual(rows[0][1],old)
            self.assertTrue(rows[0][1].startswith(worker.PREFIX+"business-project-thumbnails/7-3-"))
            self.assertEqual(rows[0][2:4],(derivative,"approved"))
            self.assertEqual(float(rows[0][4]),43.0)
            self.assertEqual(rows[1][1],old)
            client.upload_file.assert_called_once()


if __name__ == "__main__":
    unittest.main()
