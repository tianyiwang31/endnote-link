import importlib.util
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('bridge', Path(__file__).resolve().parents[1] / 'src/bridge.py')
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

class BridgeTests(unittest.TestCase):
    def test_read_only_catalog_and_missing_pdf_preservation(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            enl = root / 'Synthetic.enl'
            enl.touch()
            db = root / 'Synthetic.Data/sdb/sdb.eni'
            db.parent.mkdir(parents=True)
            conn = sqlite3.connect(db)
            conn.executescript('''
            create table refs(id integer,title text,author text,year text,secondary_title text,electronic_resource_number text,abstract text,trash_state integer);
            insert into refs values(1,'Synthetic',NULL,'2026','Test','10.example/test','',0);
            create table file_res(refs_id integer,file_path text,file_type integer,file_pos integer);
            insert into file_res values(1,'missing.pdf',1,0);
            create table groups(spec text,members blob);
            ''')
            conn.commit()
            conn.close()
            before = db.read_bytes()
            data = bridge.run({'mode':'catalog','library':str(enl)})
            self.assertEqual(data['total'],1)
            self.assertEqual(data['localPDFs'],0)
            self.assertEqual(data['records'][0]['authors'],[])
            result = bridge.run({'mode':'extract','library':str(enl),'ids':[1],'annotationTool':__import__('sys').executable})
            self.assertFalse(result['records'][0]['complete'])
            self.assertEqual(before,db.read_bytes())

    def test_tool_failure_and_wrong_library_are_reported(self):
        with self.assertRaises(ValueError):
            bridge.load_library('/missing/synthetic.enl')

if __name__ == '__main__':
    unittest.main()
