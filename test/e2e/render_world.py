import sys
from pathlib import Path
from xml.etree import ElementTree as ET

world = ET.parse(Path(__file__).with_name("pendulum.sdf"))
ground = world.find("world/model[@name='ground_plane']/link")
for i in range(12):
    for j in range(12):
        tile = ET.SubElement(ground, "visual", name=f"tile_{i}_{j}")
        ET.SubElement(tile, "pose").text = f"{i - 5.5} {j - 5.5} -0.01 0 0 0"
        box = ET.SubElement(ET.SubElement(tile, "geometry"), "box")
        ET.SubElement(box, "size").text = "1 1 0.02"
        material = ET.SubElement(tile, "material")
        color = "0.62 0.62 0.64 1" if (i + j) % 2 == 0 else "0.15 0.15 0.17 1"
        ET.SubElement(material, "ambient").text = color
        ET.SubElement(material, "diffuse").text = color
        metal = ET.SubElement(ET.SubElement(material, "pbr"), "metal")
        ET.SubElement(metal, "roughness").text = "0.7"
        ET.SubElement(metal, "metalness").text = "0"

ET.indent(world, space="  ")
world.write(sys.stdout, encoding="unicode")
