#!/usr/bin/env python3
"""Package this dependency-free extension as a sideloadable VSIX."""
import json
from pathlib import Path
import sys
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent
manifest = json.loads((root / 'package.json').read_text())
fields = {key: escape(manifest[key]) for key in ('name', 'version', 'publisher', 'displayName', 'description')}
vsix_manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="{fields['name']}" Version="{fields['version']}" Publisher="{fields['publisher']}" />
    <DisplayName>{fields['displayName']}</DisplayName>
    <Description xml:space="preserve">{fields['description']}</Description>
    <Categories>Other</Categories>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" /></Assets>
</PackageManifest>
"""
content_types = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="js" ContentType="text/javascript"/>
  <Default Extension="css" ContentType="text/css"/>
  <Default Extension="svg" ContentType="image/svg+xml"/>
  <Default Extension="md" ContentType="text/markdown"/>
  <Default Extension="py" ContentType="text/plain"/>
  <Override PartName="/extension/LICENSE" ContentType="text/plain"/>
</Types>
"""
if len(sys.argv) != 2:
    sys.exit('Usage: package_vsix.py OUTPUT.vsix')
target = Path(sys.argv[1])
with ZipFile(target, 'w', ZIP_DEFLATED) as archive:
    archive.writestr('extension.vsixmanifest', vsix_manifest)
    archive.writestr('[Content_Types].xml', content_types)
    for name in ('package.json', 'README.md', 'LICENSE', 'extension.js', 'router.js', 'view.js', 'view.css', 'local-model.js', 'activity.svg'):
        archive.write(root / name, 'extension/' + name)
print(target)
