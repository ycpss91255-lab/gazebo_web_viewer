import subprocess
import sys
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET


class FloorTest(unittest.TestCase):
    def test_pendulum_checkerboard(self):
        generator = Path(__file__).with_name("render_world.py")
        world = ET.fromstring(subprocess.check_output([sys.executable, str(generator)])).find("world")
        ground = world.find("model[@name='ground_plane']")
        self.assertEqual(ground.findtext("static"), "true")
        link = ground.find("link")
        plane = link.find("collision/geometry/plane")
        self.assertEqual(plane.findtext("normal"), "0 0 1")
        self.assertEqual(plane.findtext("size"), "20 20")
        visuals = link.findall("visual")
        self.assertEqual(len(visuals), 144, "Expected a 12 × 12 checkerboard")
        for i in range(12):
            for j in range(12):
                with self.subTest(i=i, j=j):
                    tile = link.find(f"visual[@name='tile_{i}_{j}']")
                    self.assertEqual(list(map(float, tile.findtext("pose").split())),
                                     [i - 5.5, j - 5.5, -0.01, 0, 0, 0])
                    self.assertEqual(list(map(float, tile.findtext("geometry/box/size").split())),
                                     [1, 1, 0.02])
                    color = [0.62, 0.62, 0.64, 1] if (i + j) % 2 == 0 else [0.15, 0.15, 0.17, 1]
                    material = tile.find("material")
                    self.assertIsNone(material.find("ambient"))
                    self.assertEqual(list(map(float, material.findtext("diffuse").split())), color)
                    metal = material.find("pbr/metal")
                    self.assertEqual(float(metal.findtext("roughness")), 0.7)
                    self.assertEqual(float(metal.findtext("metalness")), 0)
                    self.assertEqual(set(child.tag for child in metal), {"roughness", "metalness"})
