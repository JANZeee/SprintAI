# 本地姿态与检索模型

## 人体检测与姿态估计

Git 仓库不包含模型权重。按[快速安装](../README.md#快速安装)准备 Python 环境后，在项目根目录运行 `python scripts/prepare_models.py --only pose` 联网下载并校验两个动捕模型。已下载的文件可用 `python scripts/prepare_models.py --only pose --check` 离线检查。校验通过后，动捕可以离线运行。

两个 ONNX 文件来自 OpenMMLab 官方模型服务器，分别是下列发布包内的 `end2end.onnx`，只修改了文件名。可在本目录执行 `shasum -a 256 *.onnx` 核对文件。

| 文件 | 模型和用途 | SHA-256 |
| --- | --- | --- |
| `det.onnx` | [YOLOX-Tiny HumanArt](https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/yolox_tiny_8xb8-300e_humanart-6f3252f9.zip) 416 × 416 人体检测 | `ceb11c07298f95c50d7c5abeb906d03340c85f23aa79e3e66966e7fb6c307250` |
| `pose.onnx` | [RTMPose-M HALPE26](https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/rtmpose-m_simcc-body7_pt-body7-halpe26_700e-256x192-4d3e73dd_20230605.zip) 256 × 192 单人姿态 | `26f3a19e61304a600dfb82d1001d41d24343b89fc70a33ffc84657e0b0bf2ecf` |

## 使用范围

本地 Python 模块以 ONNX Runtime 在 CPU 上推理，无需安装完整的 PyTorch、MMPose 或 RTMLib。按检测框高度、置信度及跨帧连续性选取一名主要运动员。请尽量在单人侧面、全身入画、没有遮挡的条件下录制视频。多人交叉、机位切换或目标出画时可能跟错人，侧面重叠时也可能误分左右肢体。

每帧的 26 个点按 [HALPE26 索引定义](https://github.com/open-mmlab/mmpose/blob/main/configs/_base_/datasets/halpe26.py) 排列。坐标单位为解码图像的像素，原点在左上角，横向向右、纵向向下。第 3 列是基于 SimCC 双轴峰值的启发式分数，不是测量准确率。程序通过相邻帧相对轨迹检查左右反转，对疑似遮挡或跳变的点降低分数。低于 0.30 的点建议不参与测量。缺失点分数为 0，缺失帧不补画骨架。左右顺序与运动事件需人工核对。

## 来源

- [MMPose / RTMPose 官方项目](https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose)
- [RTMLib BodyWithFeet 发布包索引](https://github.com/Tau-J/rtmlib/blob/main/rtmlib/tools/solution/body_with_feet.py)

用于本机测试。对外分发或商用前应独立核实模型权重及其训练数据的授权条件。

## 知识库检索模型 E5

[本地语义检索模块](../semantic.py)使用多语言 E5 将教练问题和知识库段落转换成向量，供跨语言检索使用。姿态测量由上面的检测与姿态模型完成，教练解读可由另行配置的本机或云端语言模型生成。段落相似度只反映文本匹配程度，不能衡量训练建议的有效性。

原始模型为 [intfloat/multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small)。本机使用 [Xenova 量化 ONNX 版本](https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78)，固定提交为 `761b726dd34fb83930e26aab4e9ac3899aa1fa78`。在 `models` 目录运行 `shasum -a 256 e5/model_quantized.onnx e5/tokenizer.json` 即可核对。下列本地校验值与该提交的[文件元数据](https://huggingface.co/api/models/Xenova/multilingual-e5-small/revision/761b726dd34fb83930e26aab4e9ac3899aa1fa78?blobs=true)一致。

| 本机文件 | 上游文件 | SHA-256 |
| --- | --- | --- |
| `e5/model_quantized.onnx` | [onnx/model_quantized.onnx](https://huggingface.co/Xenova/multilingual-e5-small/blob/761b726dd34fb83930e26aab4e9ac3899aa1fa78/onnx/model_quantized.onnx) | `f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193` |
| `e5/tokenizer.json` | [tokenizer.json](https://huggingface.co/Xenova/multilingual-e5-small/blob/761b726dd34fb83930e26aab4e9ac3899aa1fa78/tokenizer.json) | `0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39` |

### 编码和重建

- 中文问题也使用 `query: ` 前缀。知识库条目以 `passage: ` 开头，后接章节名和正文。分词后每条输入最多保留 480 个词元，超过部分不参与本次编码。
- ONNX Runtime 在 CPU 上运行。用注意力掩码排除补齐位置后，汇总有效词元的隐藏向量，再做 L2 归一化。对非零向量，这与先按掩码求均值再做 L2 归一化等价。每条输入得到一个 384 维单精度向量。
- 在项目根目录激活 Python 环境，运行 `python scripts/prepare_models.py --only e5` 下载检索模型，再运行 `python semantic.py` 生成索引。若通过本机启动脚本安装环境，可直接运行 `../../work/venv/bin/python semantic.py`。脚本读取 `library` 中 `papers`、`books`、`sprint`、`training` 和 `coaching` 的 `index.json`，把向量缓存到 `library/vectors/`。缓存键包含编码版本和段落文本。已通过维度与有限值检查的同版本缓存会复用，缺失或失效的缓存会重建。更换模型或调整编码规则时，应同步更新 `semantic.py` 的 `VERSION` 再运行脚本，避免沿用旧向量。

### 来源与许可

[原始模型卡](https://huggingface.co/intfloat/multilingual-e5-small/blob/614241f622f53c4eeff9890bdc4f31cfecc418b3/README.md)标注 MIT。[Microsoft E5 项目说明](https://github.com/microsoft/unilm/blob/master/e5/README.md#license)指向[仓库根许可证](https://github.com/microsoft/unilm/blob/master/LICENSE)。本目录已在 [e5/LICENSE](e5/LICENSE) 保留 Microsoft Corporation 的版权、许可和免责声明，分发时请一并保留。[Xenova 的转换说明](https://huggingface.co/Xenova/multilingual-e5-small/blob/761b726dd34fb83930e26aab4e9ac3899aa1fa78/README.md)注明上游原型，该提交未单列许可证。知识库论文、书籍及其他模型的使用条件须分别查阅各自来源。

模型方法见 Wang 等人的 [Multilingual E5 Text Embeddings: A Technical Report](https://arxiv.org/abs/2402.05672)。
