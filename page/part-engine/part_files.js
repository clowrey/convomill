// The files the PART page's Python is made of: [url, bytes, sha256 (base64)]. Pyodide 314.0.8 with
// build123d 0.15.0 and what it needs, pinned: a file that changes is refused.
export const ROOT = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
export const PACKAGES = ['numpy', 'scipy', 'fonttools', 'svgwrite', 'pyparsing'];
// Those that build123d names when it starts and that hardly any part needs: scipy works out hulls and best fits, the others read and write DXF and SVG files. They are fetched
// when a script comes to one of them (part_worker.js), so the first part waits for a quarter less, and none of them has to be started.
export const LATER = ['scipy', 'ezdxf', 'pyparsing', 'svgwrite', 'svgpathtools', 'svgelements'];
/** the package that a file of the list is: 'numpy', and '' for a part of Python itself */
export const packageOf = (url) => (/([^/]+)\.whl$/.exec(url) || ['', ''])[1].split('-')[0];
export const isLater = (url) => LATER.includes(packageOf(url));
export const FILES = [
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs', 17758, 'G7jMFPlAWqp81OAMEu3QqFOd6cwCZhjW7lqWY/Nn3HA='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.asm.mjs', 1250259, 'IlFLi+aYDiigLIsdY4fOjf5mb8Tt+NVHz/Xc4p/02XI='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.asm.wasm', 9597892, '4U1JzsqbSg4nTqkY86iY3i04gLblVzps/hoiZ+zHAyk='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/python_stdlib.zip', 2545550, 'K9M5ShRb+75bvJ2darkTaru5hsb+9sFCs6KWIieqXCg='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide-lock.json', 119077, 'XcL8EZEIvBSMdFfchudnW1yH4cr9QgucNMHq73s2wBA='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl', 2960568, 'opLB9dfYoiCM1elPxGdgTBMcq80vwU/tbu/eEh5/q98='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl', 14029750, 'F+4ympV4Y1FtG7amqqDGBXb6wCfpzT1D3if1i1tZm1A='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/fonttools-4.62.1-py3-none-any.whl', 1152647, 'DRUW4HP9Co2ObZr0ZBe2omIJpCUYAkoY9whectJZlgU='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/svgwrite-1.4.3-py3-none-any.whl', 67122, '++xyK/2pEhl0BQSkFkO8bFCETkBTmmecDHVeVxx0A9U='],
  ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyparsing-3.3.2-py3-none-any.whl', 122781, '8N2CJbX46UWYC0AL1GW0uQywSYou7eDZ2+qYNy9hEMU='],
  ['https://files.pythonhosted.org/packages/2e/3f/93270c0945fde40a6a36e7f6205eecc98d6d1b149ef9732642c65ed7df47/build123d-0.15.0-py3-none-any.whl', 579411, 'Dbzr2KO8ryqLX+CT/a2QF8IUxFoaRtlql1pAj1b/Z0g='],
  ['https://files.pythonhosted.org/packages/49/d3/b8441a820a491ddfc024b0b0cf0393375b75ea13866d9c66727e54c2fc80/typing_extensions-4.16.0-py3-none-any.whl', 45571, 'SByqSBN06BPBsXatoU6X8fZ6RTnOnP6z81DXjWNwwug='],
  ['https://files.pythonhosted.org/packages/ec/74/43308315ee5c573e20000b5c1e13206d1e09592124b90af56613c45f7273/ocp_gordon-0.4.0-py3-none-any.whl', 52458, 'fL5L3k1UKwscRkBVpOwESHFGpqDDnTSuhk64rgQsHpI='],
  ['https://files.pythonhosted.org/packages/e8/02/a94d0cd04960968214b8cb29cd332b3c6c5c2355074a372e9d36b8df9670/ocpsvg-0.8.0-py3-none-any.whl', 20981, 'fjn0JBdvjPcgHgFxnFHILCRhPq/FjfGoclI8aHfbHa0='],
  ['https://files.pythonhosted.org/packages/ff/8e/43d45cf3e18e3f455e4b5ab333a7c27b8e38c4e535f7346b7148ce08eb65/trianglesolver-1.2-py3-none-any.whl', 5377, 'qgkDw3CLTitJbwbUkMrnLG/2J0sA0e3OQg/Po7K3ZoI='],
  ['https://files.pythonhosted.org/packages/18/61/118b3c58f74724b6d11b86a53d63eefbe988747d3291d763d99652263f11/bd_materials-0.2.6-py3-none-any.whl', 79140, 'Hu6HheC3Z9y6OXFL4yaUvFcM7wzXeIgGNSXiB6gBLRo='],
  ['https://files.pythonhosted.org/packages/7b/98/f6aa7fe0783e42be3093d8ef1b0ecdc22c34c0d69640dfb37f56925cb141/anytree-2.13.0-py3-none-any.whl', 45077, 'TLzxDfNrHxy6Ext+SH/z7a/J1ukyo8cAcbW3aLq5Af8='],
  ['https://files.pythonhosted.org/packages/1e/a3/bc588e2dd19274f715e95a89f5998098d8fb9301349e2545a84b1042df5e/svgpathtools-1.8.0-py2.py3-none-any.whl', 70703, 'eD9tMrN+HWCQ+zHVbmklkJaCsk7VDDYRGacy0aLGRvI='],
  ['https://files.pythonhosted.org/packages/c2/d3/eae71f9502fa4a1704395417c4fbd134ae5b488949d7fec32e2f6120faa8/nanocct-8.0.2.2-cp312-abi3-pyemscripten_2026_0_wasm32.whl', 29767515, '6V/p6FEihadunINv9LCIWTojPukD3CLGFBKMbDThbAU='],
  ['https://files.pythonhosted.org/packages/f0/33/12020ba99beaff91682b28dc0bbf0345bbc3244a4afbae7644e4fa348f23/webcolors-24.8.0-py3-none-any.whl', 15027, '/Ew7WTWK2hZFUghKjr7mN8Ih5AWSZ9D4Mls7Vg9sfwo='],
  ['https://files.pythonhosted.org/packages/fb/d7/9f420747a1edf562cabff228f8d1f7a16530ad021ea6f84c775ca15dec9b/ezdxf-1.4.5-py3-none-any.whl', 1333303, 'cKeex9QJkPYEU+PIf/6fZokH7gYc9vTAo3lNAy7CtA4='],
  ['https://files.pythonhosted.org/packages/48/2c/6c9bb53db56c8a12a736d2158a8b842a5993b96daabc29d90a098e840280/svgelements-1.9.6-py2.py3-none-any.whl', 137856, 'ilzyzAZtmOcT1bh1sdbl7rm5LoVeg169fKqycTrh3K0='],
];
