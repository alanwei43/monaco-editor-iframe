import { VFC, useRef, useState, useEffect } from 'react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';

const query = new URLSearchParams(window.location.search);
document.title = query.get("title") || "Monaco Editor";
const MSG_SOURCE = query.get("source") || "monaco-editor";
const IS_DIFF_MODE = query.get("mode") === "diff";
const IS_DEBUG = query.get("debug") === "1";
const DEFAULT_OPTIONS = query.get("create-options") || "{}";
const DEFAULT_LANGUAGE = query.get("lang") || "json";
const DEFAULT_CONTENT = query.get("value") || "";
const jsonSchema = query.get("json-schema");

const debug = (...args: unknown[]) => {
	if (IS_DEBUG) {
		console.debug.apply(console, ["[monaco-editor-frame]", ...args || []]);
	}
}

const postMsg = (action: string, payload?: unknown) => {
	debug("post message to parent: ", action, payload);
	if (!window.parent) {
		console.warn("window.parent is not defined")
		return;
	}
	if (window.parent === window) {
		console.warn("window.parent is same as window, skip post message");
		return;
	}
	window.parent.postMessage({
		source: MSG_SOURCE,
		action: action,
		payload: payload
	}, "*");
};

export const Editor: VFC = () => {
	const [editors, setEditors] = useState<{ code: monaco.editor.IStandaloneCodeEditor | null, diff: monaco.editor.IStandaloneDiffEditor | null }>({
		code: null,
		diff: null
	});
	const monacoEl = useRef(null);

	useEffect(() => {
		if (monacoEl) {
			setEditors((editors) => {
				if (editors.code || editors.diff) {
					debug("editor have already initialized");
					return editors;
				}
				const opts = {
					...JSON.parse(DEFAULT_OPTIONS),
					value: DEFAULT_CONTENT,
					language: DEFAULT_LANGUAGE,
				};
				debug("ready create editor: ", opts);

				const instances = IS_DIFF_MODE
					? { diff: monaco.editor.createDiffEditor(monacoEl.current!, opts), code: null }
					: { code: monaco.editor.create(monacoEl.current!, opts), diff: null };

				debug("success create editor");


				instances.code?.onDidChangeModelContent(function () {
					const content = instances.code?.getValue();
					debug(`编辑器内容发生变化, 最新内容为: `, content);
					postMsg("change", content);
				});

				instances.code?.addAction({
					id: 'custom-save',
					label: 'save content',
					keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
					run: () => {
						postMsg("save", {
							content: instances.code?.getValue()
						});
					}
				});

				// 设置 JSON Schema
				if (jsonSchema) {
					updateJsonSchema([{
						uri: "",
						fileMatch: ['*'], // 匹配所有文件
						schema: JSON.parse(jsonSchema)
					}])
				}

				window.addEventListener("resize", () => {
					debug("resize editor layout")
					instances.code?.layout();
					instances.diff?.layout();
				});
				postMsg("init-success", {});
				return instances;
			});
		}

		return () => {
			editors.code?.dispose();
			editors.diff?.dispose();
		};
	}, [monacoEl.current]);

	const onReceiveMessage = (msg: MessageEvent<any>) => {
		if (msg.data.source !== MSG_SOURCE) {
			return;
		}

		debug("receive message: ", msg.data);
		const actions: Record<string, {
			mode: "code" | "diff",
			callback: (payload: any) => void
		}> = {
			"updateJsonSchema": {
				mode: "code",
				callback: updateJsonSchema
			},
			"update-content": {
				mode: "code",
				callback: updateContent
			},
			"update-diff": {
				mode: "diff",
				callback: createDiff
			},
		};
		const found = actions[msg.data.action];
		if (!found) {
			throw new Error(`unknown action: ${msg.data.action}, data: `, msg.data);
		}
		if (IS_DIFF_MODE) {
			if (found.mode !== "diff") {
				throw new Error(`action ${msg.data.action} is not support in diff mode`);
			}
			if (!editors.diff) {
				console.warn(`diff editor is not ready`);
				return;
			}
		} else {
			if (!editors.code) {
				console.warn(`code editor is not ready`);
				return;
			}
		}
		found.callback(msg.data.payload);
	};

	useEffect(() => {
		window.addEventListener("message", onReceiveMessage);
		return () => window.removeEventListener("message", onReceiveMessage);
	}, [editors]);

	const updateContent = (data: { content?: string, language?: string }) => {
		if (!editors.code) {
			console.warn("code editor is not ready");
			return;
		}
		editors.code?.setValue(data.content || "");
		const model = editors.code?.getModel();
		if (model && data.language) {
			monaco.editor.setModelLanguage(model, data.language);
		}
	};
	const createDiff = (data: { original: [string, string], modified: [string, string] }) => {
		if (!editors.diff) {
			console.warn(IS_DIFF_MODE ? "diff editor is not ready" : "current is not diff mode");
			return;
		}
		editors.diff.setModel({
			original: monaco.editor.createModel(data.original[0], data.original[1]),
			modified: monaco.editor.createModel(data.modified[0], data.modified[1]),
		});
	}

	const updateJsonSchema = (jsonSchemas: Array<{ uri: string, schema: unknown, fileMatch: string[] }>) => {
		debug("update json schema: ", jsonSchemas);
		monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
			validate: true,
			schemas: jsonSchemas
		});
	}


	return <div className="full" ref={monacoEl}>
		{editors === null && <div style={{ textAlign: "center", color: "gray", marginTop: "10px" }}>loading...</div>}
	</div>;
};
