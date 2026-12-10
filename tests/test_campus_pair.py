import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import campus


class CampusPairTest(unittest.TestCase):
    def test_material_change_with_same_scene_triggers_import(self):
        with tempfile.TemporaryDirectory() as tmp:
            upstream = Path(tmp) / 'pku'
            game = Path(tmp) / 'pku-gta'
            installed = game / 'campus'
            dist = upstream / 'dist'
            for folder in (dist, installed):
                (folder / 'assets').mkdir(parents=True)
                (folder / 'assets/build-manifest.json').write_text('{"sceneSourceHash":"same"}')
                (folder / 'assets/material').write_bytes(b'original')
            (dist / 'index.html').write_text('<script defer src="assets/app.js"></script>')
            for name in campus.NOTICES:
                for folder in (installed, upstream):
                    (folder / name).parent.mkdir(exist_ok=True)
                    (folder / name).write_text(name)
            lock = dict(files=campus.inventory(installed), sceneSourceHash='same',
                        scripts=campus.entry_scripts(dist))
            (installed / 'campus.lock.json').write_text(json.dumps(lock))
            with patch.object(campus, 'CAMPUS', installed), patch.object(campus, 'ROOT', game), \
                 patch.object(campus, 'scenery_matches', return_value=True), \
                 patch.object(campus, 'sync') as sync, patch.object(campus, 'build') as build:
                campus.paired_build(upstream)
                sync.assert_not_called()
                (dist / 'assets/material').write_bytes(b'updated!')
                campus.paired_build(upstream)
                sync.assert_called_once_with(upstream, require_scenery=True)
                self.assertEqual(build.call_count, 2)

    def test_models_and_motion_must_match_compiled_viewer(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            model, motion = root / 'visitor.glb', root / 'run.json'
            model.write_bytes(b'body')
            motion.write_bytes(b'clip')
            (root / 'build-manifest.json').write_text(json.dumps(dict(
                bundle='app.js', runtimeData=[dict(file='campus-actors-test.js')])))
            (root / 'campus-actors-test.js').write_text('const source=' + json.dumps(
                dict(sha256={'visitor.glb': campus.digest(model)})) + ';')
            (root / 'app.js').write_text('/* src/campus-actor-walk.js */\nconst source=' + json.dumps(
                {'studentRun': dict(sha256=campus.digest(motion))}) + ';')
            campus.verify_actor_sources(root, root)
            motion.write_bytes(b'edit')
            with self.assertRaisesRegex(ValueError, 'run.json'):
                campus.verify_actor_sources(root, root)
            motion.write_bytes(b'clip')
            model.write_bytes(b'edit')
            with self.assertRaisesRegex(ValueError, 'visitor.glb'):
                campus.verify_actor_sources(root, root)

    def test_libraries_extracts_hooks_runtime_without_regex_surgery(self):
        with tempfile.TemporaryDirectory() as tmp:
            bundle = Path(tmp) / 'app-test.js'
            runtime = 'var YY=YY||{};(function(Y){const Core=Y.YanyuanCore;Core.Hooks={configure(){}};})(YY);'
            bundle.write_text(runtime + campus.MARKER + 'console.log(1);})(YY);')
            self.assertEqual(campus.libraries(bundle), runtime)
            bad = Path(tmp) / 'app-nohooks.js'
            bad.write_text('var YY=YY||{};' + campus.MARKER + 'console.log(1);})(YY);')
            with self.assertRaisesRegex(ValueError, 'YanyuanCore.Hooks'):
                campus.libraries(bad)
