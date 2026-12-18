"""Generate a disposable service fixture without reading any athlete's record."""

import subprocess
import tempfile
from pathlib import Path
from unittest.mock import patch

from test_evidence import sample

import app


def isolated_demo(case, *, video=False):
    """Patch only this test's DATA path. Remove it even when an assertion fails."""
    root = Path(case.enterContext(tempfile.TemporaryDirectory(prefix="sprintai-test-")))
    case.enterContext(patch.object(app, "DATA", root))
    target = root / "demo"
    target.mkdir()
    run = sample()
    run.update(
        id="demo",
        name="synthetic.mp4",
        model="synthetic",
        demo=True,
        stage="途中跑",
        created=0,
        start=36,
        frameCount=122,
        fps=120,
        timing=False,
    )
    run["frames"] = run["frames"][: run["frameCount"]]
    app.update_metrics(run, events=run["events"])
    app.save(target / "analysis.json", run)
    if video:
        # Exercise actual HTTP byte ranges against an MP4 with no people in it.
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                f"color=black:s={run['width']}x{run['height']}:r={run['fps']}",
                "-frames:v",
                str(run["frameCount"]),
                "-c:v",
                "mpeg4",
                str(target / "video.mp4"),
            ],
            check=True,
        )
