import os
import re
import json

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGET_DIRS = ['src', 'ui/src']

def is_target_file(filename):
    return filename.endswith(('.ts', '.tsx', '.js', '.jsx'))

def extract_imports(file_content):
    # Regex to match: import ... from 'pkg', require('pkg'), export ... from 'pkg', import('pkg')
    imports = []
    
    # match standard es6 imports/exports
    es6_regex = re.compile(r'(?:import|export)\s+(?:.*?)\s*from\s+[\'"]([^\'"]+)[\'"]')
    imports.extend(es6_regex.findall(file_content))
    
    # match side-effect imports: import 'pkg'
    es6_side_effect = re.compile(r'import\s+[\'"]([^\'"]+)[\'"]')
    imports.extend(es6_side_effect.findall(file_content))
    
    # match dynamic imports and requires
    dynamic_regex = re.compile(r'(?:require|import)\s*\(\s*[\'"]([^\'"]+)[\'"]\s*\)')
    imports.extend(dynamic_regex.findall(file_content))
    
    return list(set(imports))

def resolve_path(base_file, import_str):
    if import_str.startswith('.'):
        base_dir = os.path.dirname(base_file)
        raw_path = os.path.normpath(os.path.join(base_dir, import_str))
        
        # We don't append extensions perfectly, but we can clean it to relative path from ROOT
        rel_path = os.path.relpath(raw_path, ROOT_DIR)
        rel_path = rel_path.replace('\\', '/')
        
        # Simple resolution logic: since TS imports often omit extensions, 
        # we will just use the path without extension as the node ID for internal modules.
        # But to be clean, let's strip any existing extensions from the resolved path for uniform IDs.
        if rel_path.endswith(('.ts', '.tsx', '.js', '.jsx')):
            rel_path = rel_path.rsplit('.', 1)[0]
        
        return rel_path, True
    else:
        # External dependency or alias (assuming mostly external if not starting with .)
        # We'll just grab the main package name (e.g. 'react' from 'react/dom')
        if import_str.startswith('@'):
            parts = import_str.split('/')
            pkg = '/'.join(parts[:2]) if len(parts) > 1 else import_str
            return pkg, False
        else:
            pkg = import_str.split('/')[0]
            return pkg, False

def build_graph():
    nodes_dict = {}
    edges_list = []
    
    # Helper to add node
    def add_node(node_id, label, group):
        if node_id not in nodes_dict:
            nodes_dict[node_id] = {
                "id": node_id,
                "label": label,
                "group": group,
                "title": node_id
            }
            
    # Process all files
    for d in TARGET_DIRS:
        search_dir = os.path.join(ROOT_DIR, d)
        if not os.path.exists(search_dir):
            continue
            
        for root, dirs, files in os.walk(search_dir):
            for file in files:
                if is_target_file(file):
                    full_path = os.path.join(root, file)
                    rel_to_root = os.path.relpath(full_path, ROOT_DIR).replace('\\', '/')
                    
                    node_id = rel_to_root.rsplit('.', 1)[0] # Strip extension for uniformity
                    label = os.path.basename(file)
                    group = os.path.dirname(rel_to_root)
                    
                    add_node(node_id, label, group)
                    
                    try:
                        with open(full_path, 'r', encoding='utf-8') as f:
                            content = f.read()
                    except Exception:
                        continue
                        
                    imports = extract_imports(content)
                    
                    for imp in imports:
                        target_id, is_internal = resolve_path(full_path, imp)
                        
                        if not is_internal:
                            add_node(target_id, target_id, "External Dependencies")
                        
                        edges_list.append({
                            "from": node_id,
                            "to": target_id
                        })
                        
    return list(nodes_dict.values()), edges_list

def main():
    nodes, edges = build_graph()
    
    graph_data = {
        "nodes": nodes,
        "edges": edges
    }
    
    out_json_path = os.path.join(ROOT_DIR, '.graphify_detect.json')
    with open(out_json_path, 'w', encoding='utf-8') as f:
        json.dump(graph_data, f, indent=2)
        
    print(f"Generated graph data with {len(nodes)} nodes and {len(edges)} edges.")
    print(f"Saved JSON to {out_json_path}")
    
    # Generate HTML
    html_content = f"""<!DOCTYPE html>
<html>
<head>
    <title>Codebase Knowledge Graph</title>
    <script type="text/javascript" src="https://unpkg.com/vis-network/standalone/umd/vis-network.min.js"></script>
    <style type="text/css">
        body, html {{ margin: 0; padding: 0; width: 100%; height: 100%; background: #0a0a0a; color: #fff; font-family: sans-serif; }}
        #mynetwork {{ width: 100%; height: 100%; }}
        .overlay {{ position: absolute; top: 10px; left: 10px; background: rgba(0,0,0,0.8); padding: 15px; border-radius: 8px; border: 1px solid #333; }}
        h1 {{ margin: 0 0 10px 0; font-size: 1.2rem; }}
        p {{ margin: 0; font-size: 0.9rem; color: #aaa; }}
    </style>
</head>
<body>
    <div class="overlay">
        <h1>Codebase Knowledge Graph</h1>
        <p>Nodes: {len(nodes)} | Edges: {len(edges)}</p>
    </div>
    <div id="mynetwork"></div>

    <script type="text/javascript">
        var graphData = {json.dumps(graph_data)};
        
        var container = document.getElementById('mynetwork');
        
        var nodes = new vis.DataSet(graphData.nodes);
        var edges = new vis.DataSet(graphData.edges);

        var data = {{
            nodes: nodes,
            edges: edges
        }};
        
        var options = {{
            nodes: {{
                shape: 'dot',
                size: 16,
                font: {{ color: '#ffffff', size: 12, face: 'sans-serif' }},
                borderWidth: 2
            }},
            edges: {{
                color: {{ color: 'rgba(255,255,255,0.1)', highlight: 'rgba(255,255,255,0.5)' }},
                arrows: {{ to: {{ enabled: true, scaleFactor: 0.5 }} }},
                smooth: {{ type: 'continuous' }}
            }},
            physics: {{
                barnesHut: {{ gravitationalConstant: -20000, centralGravity: 0.3, springLength: 95, springConstant: 0.04, damping: 0.09 }},
                stabilization: {{ iterations: 200 }}
            }},
            groups: {{
                "External Dependencies": {{ color: {{ background: '#333333', border: '#666666' }} }}
            }}
        }};
        
        var network = new vis.Network(container, data, options);
    </script>
</body>
</html>
"""
    
    out_html_path = os.path.join(ROOT_DIR, 'graphify.html')
    with open(out_html_path, 'w', encoding='utf-8') as f:
        f.write(html_content)
        
    print(f"Saved interactive HTML to {out_html_path}")

if __name__ == "__main__":
    main()
