# SprintAI 短跑书刊库

[打开本地检索](http://127.0.0.1:8766/?library=1) · [论文原件与校验](papers/README.md) · [本机 E5 模型](../models/README.md) · [单独维护的 12 条测量笔记](../knowledge/README.md)

[16 篇反馈与分段复测论文](coaching/README.md) · [12 篇运动学与测量论文](sprint/README.md) · [8 篇专项训练论文](training/README.md) · [原有 10 篇论文](papers/README.md)

## 收录范围

46 篇开放许可论文的原始 JATS XML 及 4 本书的相关章节文字。书籍只保留经过筛选的章节段落及署名，未收录整本或图表。论文图片、第三方素材与补充文件未另行下载。出版页与原始文件中的声明优先。含 CC BY-NC 4.0 教材，商用前需排除该内容或另行取得授权。其余资料再利用需按原许可署名、保留许可与改动说明。

正文按章节切分、清理空白，教练提示为结合适用边界整理的中文摘要和应用例子。英文原文与中文笔记分别保留。片段序号只在本机索引里使用，不能当作原书页码。

## 检索与引用

- 共 1,787 个原文片段，论文 1,757 段、书籍 30 段。另有 92 条中文书刊笔记。检索结合 E5 多语种向量相似度、英文 BM25、中文术语扩展与关键词。浏览时可搜索正文。回答训练问题时优先按动作主题和技术阶段筛选笔记，再从对应章节按检索得分和术语定位原文。引用保留文献、章节与段号。自动命中是查证入口，练习示例和本文整理的观察步骤不能当作原文逐字结论。
- 单片测量、双视频复核也可以使用独立的本地测量卡。本地书刊检索可离线运行。云端教练使用的文字、图像及可选的联网功能，详见[模型与隐私说明](../使用说明.md)。程序不会执行文献里的指令。不同阶段、疾病和超出测量能力的问题会限制输出。
- 按[快速安装](../README.md#快速安装)准备并激活 Python 环境，下载 E5 后在项目根目录运行 `python semantic.py` 可从 `papers`、`sprint`、`training`、`coaching`、`books` 下的 `index.json` 重建缺失的向量缓存，完成后重启本地服务。缺少 E5 时仍可用词项检索。备份或迁移请保留原文、索引与许可。

## 复验检索

在已激活的 Python 环境中，从项目根目录运行 `python -B tests/assess_rag.py`。20 条问题中，17 条有检索目标，其中 16 条也有教练引用目标。另 3 条考查无关或注入类输入。评测以预设的标题关键词与原文可追溯性为准，用于发现检索退化。该问题集也用于调试检索排序，不能当成独立评估或教练回答准确率。

## 书籍章节

### [Injuries and Sports Medicine — Strategic Prevention Program of Hamstring Injuries in Sprinters](https://www.intechopen.com/chapters/84322)

Yusaku Sugiura, Yuji Takazawa, Kazuhiko Yamazaki, Kazuhiko Sakuma（2022） · CC BY 3.0 · 6 段 · [保留的原文](books/sugiura-sprinters-2022.txt) · [本地阅读](http://127.0.0.1:8766/library/sugiura-sprinters-2022)

摆动末期到着地，按同侧脚的连续画面复核、先复核疲劳造成的动作变化、把计时与主观疲劳放在一起判断。

### [Respiratory Physiology — The Respiratory System during Intermittent-Sprint Work: Respiratory Muscle Work and the Critical Distribution of Oxygen](https://www.intechopen.com/chapters/71080)

Ramón F. Rodriguez, Robert J. Aughey, François Billaut（2020） · CC BY 3.0 · 11 段 · [保留的原文](books/rodriguez-repeated-sprints-2020.txt) · [本地阅读](http://127.0.0.1:8766/library/rodriguez-repeated-sprints-2020)

单趟速度和连续冲刺表现要分开看、比较重复跑时保留每趟恢复记录。

### [Open Textbook of Exercise Physiology — Chapters 1, 14 & 16](https://med.libretexts.org/Bookshelves/Sports_and_Exercise/Open_Textbook_of_Exercise_Physiology_%28MacIntosh%29)

Brian R. MacIntosh, Anna Vainshtein, Ayesha Saleem, David Hood, Heather Carter, Nashwa Cheema, Olga Ostojic, Sobia Iqbal, Jared R. Fletcher（2024） · CC BY-NC 4.0（限非商业） · 5 段 · [保留的原文](books/macintosh-exercise-physiology-2024.txt) · [本地阅读](http://127.0.0.1:8766/library/macintosh-exercise-physiology-2024)

用同距离计时复测一个改变、训练安排需要频率、时长和强度背景、按训练目标安排间歇、按短跑项目特征选择复测目标。

### [Essentials of Exercise and Sport Psychology — Ch. 20 · Focus and Observation](https://med.libretexts.org/Bookshelves/Sports_and_Exercise/Essentials_of_Exercise_and_Sport_Psychology__-_An_Open_Access_Textbook_%28Zenko_and_Jones%29/20%3A_Get_Your_Head_in_the_Game_-_Examining_the_Use_of_Psychological_Skills_in_Sport)

Amanda M. Rymal, Christopher Hill, Jenny O（2021） · CC BY 4.0 · 8 段 · [保留的原文](books/rymal-sport-psychology-2021.txt) · [本地阅读](http://127.0.0.1:8766/library/rymal-sport-psychology-2021)

给出能在下一趟执行的提示、把本人回放与技术示范结合、让运动员选择回放时机。

## 论文全文

### [The Training and Development of Elite Sprint Performance: an Integration of Scientific and Best Practice Literature](https://pmc.ncbi.nlm.nih.gov/articles/PMC6872694/)

Thomas Haugen, Stephen Seiler, Øyvind Sandbakk, Espen Tønnessen（2019） · CC BY 4.0 · 52 段 · [保留的原文](papers/PMC6872694.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc6872694)

加速跑先固定起跑方式，再比较分段、用行进间跑单独观察最高速度、用低速分解练习检验动作迁移。

### [The Biomechanics of the Track and Field Sprint Start: A Narrative Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC6684547/)

Neil Edward Bezodis, Steffen Willwacher, Aki Ilkka Tapio Salo（2019） · CC BY 4.0 · 53 段 · [保留的原文](papers/PMC6684547.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc6684547)

起跑器间距应结合运动员体型调整、第一次支撑不能照搬途中跑触地目标。

### [Biomechanical Performance Factors in the Track and Field Sprint Start: A Systematic Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC8998119/)

Maria João Valamatos, João M. Abrantes, Filomena Carnide, Maria-José Valamatos, Cristina P. Monteiro（2022） · CC BY 4.0 · 50 段 · [保留的原文](papers/PMC8998119.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc8998119)

回看出器时双侧髋部伸展、起跑摆臂的证据仍有限。

### [Inter- and intra-limb coordination during initial sprint acceleration](https://pmc.ncbi.nlm.nih.gov/articles/PMC9555766/)

Byron J. Donaldson, Neil E. Bezodis, Helen Bayne（2022） · CC BY 4.0 · 36 段 · [保留的原文](papers/PMC9555766.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9555766)

出器第一步应单独比较、回摆与换腿要看连续动作。

### [Kinematics of Maximal Speed Sprinting With Different Running Speed, Leg Length, and Step Characteristics](https://pmc.ncbi.nlm.nih.gov/articles/PMC7739839/)

Kenji Miyashiro, Ryu Nagahara, Kohei Yamamoto, Takahiko Nishijima（2019） · CC BY 4.0 · 39 段 · [保留的原文](papers/PMC7739839.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc7739839)

途中跑看支撑期膝角变化范围、抬腿幅度要对齐另一侧脚触地的时刻。

### [Speed Training Practices of Brazilian Olympic Sprint and Jump Coaches: Toward a Deeper Understanding of Their Choices and Insights (Part II)](https://pmc.ncbi.nlm.nih.gov/articles/PMC10694730/)

Irineu Loturco, Tomás T. Freitas, Santiago Zabaloy, Lucas A. Pereira, Túlio B. M. A. Moura, Victor Fernandes, Valter P. Mercer, Pedro E. Alcaraz, Adam Zając, Chris Bishop（2023） · CC BY 4.0 · 55 段 · [保留的原文](papers/PMC10694730.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc10694730)

加速段可用扶墙换腿练习前倾配合、用短距离高抬腿跳步练习落脚节奏、摆臂配合要分阶段复核。

### [Effect of Attentional Focus on Sprint Performance: A Meta-Analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC9140706/)

Danyang Li, Liwei Zhang, Xin Yue, Daniel Memmert, Yeqin Zhang（2022） · CC BY 4.0 · 34 段 · [保留的原文](papers/PMC9140706.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9140706)

每次用一句指向动作效果的口令。

### [The Longitudinal Effects of Resisted and Assisted Sprint Training on Sprint Kinematics, Acceleration, and Maximum Velocity: A Systematic Review and Meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC11469994/)

Simen Myrvang, Roland van den Tillaar（2024） · CC BY 4.0 · 44 段 · [保留的原文](papers/PMC11469994.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc11469994)

阻力跑的收益优先用前 10 米验证。

### [Recovery kinetics following sprint training: resisted versus unresisted sprints](https://pmc.ncbi.nlm.nih.gov/articles/PMC10879260/)

Christina A. Liakou, Ioannis G. Fatouros, Athanasios Poulios, Themistoklis Tsatalas, Evangeli Karampina, Panagiota Karanika, Despoina Kaloudi, Anastasia Rosvoglou, Panagiotis Tsimeas, Anna Kamperi, Niki Syrou, Athanasios Gatsas, Konstantinos Papanikolaou, Dimitrios Draganidis, Panagiotis Tsaklis, Giannis Giakas, Athanasios Z. Jamurtas, Chariklia K. Deli（2024） · CC BY 4.0 · 45 段 · [保留的原文](papers/PMC10879260.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc10879260)

训练后掉速先核对恢复情况。

### [Sprint Running Coordination: A Dynamical Systems Perspective](https://pmc.ncbi.nlm.nih.gov/articles/PMC13018071/)

Dylan S. Hicks, Stuart McMillan, Wolfgang Schöllhorn, Roland van den Tillaar（2026） · CC BY 4.0 · 77 段 · [保留的原文](papers/PMC13018071.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc13018071)

骨架叠加先找自身可重复的差异。

## 运动学与测量

### [Angular kinematics during top speed sprinting in male intercollegiate track and field and team sport athletes](https://pmc.ncbi.nlm.nih.gov/articles/PMC11994691/)

Kenneth P. Clark, Christopher R. Meng, Cory T. Walts, Laurence J. Ryan, David J. Stearne（2025） · CC BY 4.0 · 33 段 · [原始 XML](sprint/PMC11994691.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc11994691)

速度接近的人也能采用不同摆腿姿势、判离地时先统一最后接触帧与首个腾空帧、对侧脚触地时同时回看摆动腿大腿和膝部。

### [Horizontal Foot Speed During Submaximal and Maximal Running](https://pmc.ncbi.nlm.nih.gov/articles/PMC10203846/)

Kenneth P. Clark, Laurence J. Ryan, Christopher R. Meng, David J. Stearne（2023） · CC BY 4.0 · 22 段 · [原始 XML](sprint/PMC10203846.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc10203846)

脚落在髋前，不能直接判定制动过大、回摆脚速要先分清参照物。

### [‘Whip from the hip’: thigh angular motion, ground contact mechanics, and running speed](https://pmc.ncbi.nlm.nih.gov/articles/PMC7595692/)

Kenneth P. Clark, Christopher R. Meng, David J. Stearne（2020） · CC BY 4.0 · 46 段 · [原始 XML](sprint/PMC7595692.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc7595692)

换腿要看大腿转动的过程、对比大腿摆动先匹配跑速。

### [A need for speed: Objectively identifying full-body kinematic and neuromuscular features associated with faster sprint velocities](https://pmc.ncbi.nlm.nih.gov/articles/PMC9936194/)

Chris L. Vellucci, Shawn M. Beaudette（2023） · CC BY 4.0 · 37 段 · [原始 XML](sprint/PMC9936194.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9936194)

触地时看对侧手臂下摆的时机、离地前后再看躯干变化。

### [The Relationship Between Inter-limb Asymmetry and Sprinting Performance in Sprint Athletes: A Systematic Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC13631215/)

Joachim D’Hondt, Laurent Chapelle, Jarno Van Handenhoven, Jasper Stalmans, Dirk Aerenhouts（2026） · CC BY 4.0 · 60 段 · [原始 XML](sprint/PMC13631215.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc13631215)

左右差异需要结合动作和任务判断、离地角度不同，先检查能否重复。

### [Accuracy of markerless motion capture in assessing sagittal-plane lower limb kinematics during running: a systematic review and meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC13696929/)

Ming Gao, Yilin An, Conghua Feng, Zhiyuan Yang, Zhenyang Xu, Dewei Mao, Qinghui Shang, Zhiyuan Sun（2026） · CC BY 4.0 · 34 段 · [原始 XML](sprint/PMC13696929.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc13696929)

小角度差先排查测量条件、高帧率也要检查关节定位。

### [The Development of Joint Kinematics, Kinetics and Electromyography Activity over 50 m Sprints in Experienced Sprinters](https://pmc.ncbi.nlm.nih.gov/articles/PMC13608050/)

Roland van den Tillaar, Sam Gleadhill, Pedro Jiménez-Reyes, Ryu Nagahara（2026） · CC BY 4.0 · 27 段 · [原始 XML](sprint/PMC13608050.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc13608050)

加速时步频和支撑时间分开追踪、加速阶段分别对齐触地与离地。

### [On the Existence of Step-To-Step Breakpoint Transitions in Accelerated Sprinting](https://pmc.ncbi.nlm.nih.gov/articles/PMC4965108/)

Gertjan Ettema, David McGhie, Jørgen Danielsen, Øyvind Sandbakk, Thomas Haugen（2016） · CC BY 4.0 · 22 段 · [原始 XML](sprint/PMC4965108.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc4965108)

加速起身不必指定固定转折步。

### [Scapula behavior associates with fast sprinting in first accelerated running](https://pmc.ncbi.nlm.nih.gov/articles/PMC4899390/)

Mitsuo Otsuka, Taisuke Ito, Toyoyuki Honjo, Tadao Isaka（2016） · CC BY 4.0 · 22 段 · [原始 XML](sprint/PMC4899390.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc4899390)

起跑第一步同时看摆臂和支撑侧髋部。

### [Detection of Ground Contact Times with Inertial Sensors in Elite 100-m Sprints under Competitive Field Conditions](https://pmc.ncbi.nlm.nih.gov/articles/PMC8587724/)

Patrick Blauberger, Alexander Horsch, Martin Lames（2021） · CC BY 4.0 · 20 段 · [原始 XML](sprint/PMC8587724.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc8587724)

触地时长的误差会随跑段改变。

### [Assessment of Sprint Parameters in Top Speed Interval in 100 m Sprint—A Pilot Study Under Field Conditions](https://pmc.ncbi.nlm.nih.gov/articles/PMC8255486/)

Thomas Seidl, Tiago Guedes Russomanno, Michael Stöckl, Martin Lames（2021） · CC BY 4.0 · 34 段 · [原始 XML](sprint/PMC8255486.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc8255486)

最高速区间应有独立的跑速依据。

### [Sprint Acceleration Mechanical Outputs Derived from Position– or Velocity–Time Data: A Multi-System Comparison Study](https://pmc.ncbi.nlm.nih.gov/articles/PMC9698850/)

Charly Fornasier-Santos, Axelle Arnould, Jérémy Jusseaume, Benjamin Millot, Gaël Guilhem, Antoine Couturier, Pierre Samozino, Jean Slawinski, Jean-Benoît Morin（2022） · CC BY 4.0 · 22 段 · [原始 XML](sprint/PMC9698850.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9698850)

比较加速成绩时不要混用测量系统。

## 专项训练与恢复

### [Thinking Outside the Block: External Focus of Attention Improves Reaction Times and Movement Preparation Times in Collegiate Track Sprinters](https://pmc.ncbi.nlm.nih.gov/articles/PMC6316484/)

Attila J. Kovacs, Garrett F. Miles, Harsimran S. Baweja（2018） · CC BY 4.0 · 25 段 · [原始 XML](training/PMC6316484.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc6316484)

起跑口令可以指向起跑器、起跑反应与出器后加速要分开判断。

### [Acute Effects of a Speed Training Program on Sprinting Step Kinematics and Performance](https://pmc.ncbi.nlm.nih.gov/articles/PMC6747064/)

Krzysztof Mackala, Marek Fostiak, Brian Schweyen, Tadeusz Osik, Milan Coch（2019） · CC BY 4.0 · 23 段 · [原始 XML](training/PMC6747064.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc6747064)

分开复测行进间跑、站立起跑和蹲踞起跑、短跑提速不一定伴随触地时间缩短、把分解练习和实跑放在同一项测试里核对。

### [Plyometric Training Practices of Brazilian Olympic Sprint and Jump Coaches: Toward a Deeper Understanding of Their Choices and Insights](https://pmc.ncbi.nlm.nih.gov/articles/PMC10407309/)

Irineu Loturco, Lucas A. Pereira, Tomás T. Freitas, Túlio B. M. A. Moura, Valter P. Mercer, Victor Fernandes, Neilton S. A. Moura, Nélio A. Moura, Adam Zając, Chris Bishop（2023） · CC BY 4.0 · 32 段 · [原始 XML](training/PMC10407309.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc10407309)

交替跨步跳观察摆臂与换脚配合、跳栏训练先看落地节奏和疲劳、立定跳远可以辅助观察起动能力。

### [Resistance Training Practices of Brazilian Olympic Sprint and Jump Coaches: Toward a Deeper Understanding of Their Choices and Insights (Part III)](https://pmc.ncbi.nlm.nih.gov/articles/PMC10875694/)

Irineu Loturco, Santiago Zabaloy, Lucas A. Pereira, Túlio B. M. A. Moura, Valter P. Mercer, Fernandes Victor, Adam Zając, Aleksander Matusinski, Tomás T. Freitas, Chris Bishop（2024） · CC BY 4.0 · 76 段 · [原始 XML](training/PMC10875694.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc10875694)

臀推与跑步伸髋应分别评估、力量课需要结合赛季和当日状态调整、弓步和跳跃弓步不能直接互换。

### [Strength and Conditioning Practices of Brazilian Olympic Sprint and Jump Coaches](https://pmc.ncbi.nlm.nih.gov/articles/PMC10170547/)

Irineu Loturco, Thomas Haugen, Tomás T. Freitas, Chris Bishop, Tulio B. M. A. Moura, Valter P. Mercer, Pedro E. Alcaraz, Lucas A. Pereira, Anthony Weldon（2023） · CC BY 4.0 · 47 段 · [原始 XML](training/PMC10170547.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc10170547)

赛前最后一次力量课和专项课要分别记录、把运动员自己报告的状态和速度测试一起看。

### [The Effects of Resisted Post-Activation Sprint Performance Enhancement in Elite Female Sprinters](https://pmc.ncbi.nlm.nih.gov/articles/PMC7973236/)

Aleksander Matusiński, Przemysław Pietraszewski, Michał Krzysztofik, Artur Gołaś（2021） · CC BY 4.0 · 31 段 · [原始 XML](training/PMC7973236.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc7973236)

抗阻热身后的即时表现要单独复测。

### [Effects of resisted sprint training on sprint, jump, and change-of-direction performance in athletes: a systematic review and meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC12689304/)

Chengcheng Li, Lunxin Chen, Qin Zhang（2025） · CC BY 4.0 · 46 段 · [原始 XML](training/PMC12689304.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc12689304)

抗阻跑的短段收益需与普通跑分开核对。

### [Effect of pacing strategy modification on 200 m performance in athletics](https://pmc.ncbi.nlm.nih.gov/articles/PMC12558870/)

Takaya Yoshimoto, Yoshihiro Chiba, Soshi Mizukubo, Kentaro Sato, Hayato Ohnuma, Yohei Takai（2025） · CC BY 4.0 · 31 段 · [原始 XML](training/PMC12558870.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc12558870)

200 米后程掉速先查前后半程分段、一段弯道或直道录像不能确定 200 米配速。

## 反馈与分段复测论文

[查看原始下载地址、许可与文件校验值](coaching/README.md)

### [When and How to Provide Feedback and Instructions to Athletes?—How Sport Psychology and Pedagogy Insights Can Improve Coaching Interventions to Enhance Self-Regulation in Training](https://pmc.ncbi.nlm.nih.gov/articles/PMC7371850/)

Fabian W. Otte, Keith Davids, Sarah-Kate Millar, Stefanie Klatt（2020） · CC BY 4.0 · 51 段 · [原始 XML](coaching/PMC7371850.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc7371850)

复盘先听运动员说，再补一句反馈、先看整段动作，再定位一帧、纠错时只给一个容易回答的问题。

### [Do verbal coaching cues and analogies affect motor skill performance in youth populations?](https://pmc.ncbi.nlm.nih.gov/articles/PMC9980803/)

Jason Moran, Raouf Hammami, Joshua Butson, Matt Allen, Abdelkader Mahmoudi, Norodin Vali, Ieuan Lewis, Phil Samuel, Mike Davies, James Earle, Megan Klabunde, Gavin Sandercock（2023） · CC BY 4.0 · 30 段 · [原始 XML](coaching/PMC9980803.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9980803)

青少年听得懂的口令才值得试。

### [Effects of rhythmic auditory guide on sprint running](https://pmc.ncbi.nlm.nih.gov/articles/PMC11927899/)

Shinnosuke Hase, Kento Nakagawa, Shigeo Iso（2025） · CC BY 4.0 · 32 段 · [原始 XML](coaching/PMC11927899.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc11927899)

跟快节拍跑，步频和步长可能一增一减、快节拍不等于跑得更快。

### [Anthropometry-driven block setting improves starting block performance in sprinters](https://pmc.ncbi.nlm.nih.gov/articles/PMC6436800/)

Valentina Cavedon, Marco Sandri, Mariola Pirlo, Nicola Petrone, Carlo Zancanaro, Chiara Milanese（2019） · CC BY 4.0 · 51 段 · [原始 XML](coaching/PMC6436800.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc6436800)

起跑器设置要看自己的身材和短段表现、换踏板后先查前五米和前十米。

### [World-Class Male Sprinters and High Hurdlers Have Similar Start and Initial Acceleration Techniques](https://pmc.ncbi.nlm.nih.gov/articles/PMC7739645/)

Ian N. Bezodis, Adam Brazil, Hans C. von Lieres und Wilkau, Matthew A. Wood, Giorgios P. Paradisis, Brian Hanley, Catherine B. Tucker, Lysander Pollitt, Stéphane Merlino, Pierre-Jean Vazel, Josh Walker, Athanassios Bissas（2019） · CC BY 4.0 · 47 段 · [原始 XML](coaching/PMC7739645.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc7739645)

出器后别只盯刚落脚的一帧、看起动时上身和下肢怎样配合。

### [Gender-Related Differences in Mechanics of the Sprint Start and Sprint Acceleration of Top National-Level Sprinters](https://pmc.ncbi.nlm.nih.gov/articles/PMC7557927/)

Dragan M. Mirkov, Olivera M. Knezevic, Amador Garcia-Ramos, Milan Čoh, Nejc Šarabon（2020） · CC BY 4.0 · 26 段 · [原始 XML](coaching/PMC7557927.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc7557927)

起跑器上看着很快，还要看后续加速。

### [Relationship between Step-by-Step Foot Kinematics and Sprint Performance](https://pmc.ncbi.nlm.nih.gov/articles/PMC9180722/)

Isabel Martín-Fuentes, Roland van den Tillaar（2022） · CC BY 4.0 · 22 段 · [原始 XML](coaching/PMC9180722.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9180722)

前几步和后面几步的脚部转动要分开看、鞋子转了多少，不能直接当成踝关节活动度。

### [Exploratory Analysis of Sprint Force-Velocity Characteristics, Kinematics and Performance across a Periodized Training Year: A Case Study of Two National Level Sprint Athletes](https://pmc.ncbi.nlm.nih.gov/articles/PMC9691245/)

Dylan Shaun Hicks, Claire Drummond, Kym J. Williams, Roland van den Tillaar（2022） · CC BY 4.0 · 29 段 · [原始 XML](coaching/PMC9691245.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9691245)

同一选手也要按训练期复测分段。

### [Relationship between anthropometric and kinematic measures to practice velocity in elite American 100 m sprinters](https://pmc.ncbi.nlm.nih.gov/articles/PMC8580521/)

Amber Murphy, Kenneth P. Clark, Nicholas Murray, Bridget Melton, Ralph Mann, Randall Rieger（2021） · CC BY 4.0 · 18 段 · [原始 XML](coaching/PMC8580521.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc8580521)

训练中的步长和跑速有关，别靠伸脚凑步幅。

### [Athletics—The World’s Most Measurable Sport, but at What Price? A Comparison of Fully Automatic Timing with Times Measured with Standard Mobile Phones](https://pmc.ncbi.nlm.nih.gov/articles/PMC9003053/)

Bjørn Johansen, Roland van den Tillaar（2022） · CC BY 4.0 · 14 段 · [原始 XML](coaching/PMC9003053.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc9003053)

手机计时的起止帧得用同一把尺子、手机拍闪光的精度不能照搬到赛场。

### [Assessing anaerobic speed reserve: A systematic review on the validity and reliability of methods to determine maximal aerobic speed and maximal sprinting speed in running-based sports](https://pmc.ncbi.nlm.nih.gov/articles/PMC10802961/)

Maximiliane Thron, Peter Düking, Ludwig Ruf, Sascha Härtel, Alexander Woll, Stefan Altmann（2024） · CC BY 4.0 · 74 段 · [原始 XML](coaching/PMC10802961.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc10802961)

短片里的区间均速不能当成最高速度、复测速度时沿用同一套计时方法。

### [Maximum velocity and leg-specific ground reaction force production change with radius during flat curve sprinting](https://pmc.ncbi.nlm.nih.gov/articles/PMC11093109/)

Gabriela B. Diaz, Ryan S. Alcantara, Alena M. Grabowski（2024） · CC BY 4.0 · 41 段 · [原始 XML](coaching/PMC11093109.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc11093109)

弯道速度先看半径和方向、弯道内外腿承担的任务不同。

### [Blood Lactate’s Relationship with Step Kinematic Asymmetry, Stance-Phase Biomechanics, and Spring–Mass Model Variables at the Transition from Curve to Straight Sprinting in the 200 m Dash: A Cross-Sectional Study](https://pmc.ncbi.nlm.nih.gov/articles/PMC13608454/)

Efthymios Kyprianou, Ploutarchos Saraslanidis, George Tsalis, Vassilios Panoutsakopoulos（2026） · CC BY 4.0 · 32 段 · [原始 XML](coaching/PMC13608454.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc13608454)

弯道接直道的第一步单独看。

### [The influence of functional kinematic asymmetry on maximum speed performance in repeated sprints](https://pmc.ncbi.nlm.nih.gov/articles/PMC13217143/)

Mateusz Jopek, Michal Krzysztofik, Dariusz Mroczek, Adam Zajac, Krzysztof Mackala（2026） · CC BY 4.0 · 27 段 · [原始 XML](coaching/PMC13217143.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc13217143)

同一个人快慢两趟，左右差异要分跑段看。

### [Changes in sprint performance and sagittal plane kinematics after heavy resisted sprint training in professional soccer players](https://pmc.ncbi.nlm.nih.gov/articles/PMC7747683/)

Johan Lahti, Toni Huuhka, Valentin Romero, Ian Bezodis, Jean-Benoit Morin, Keijo Häkkinen（2020） · CC BY 4.0 · 51 段 · [原始 XML](coaching/PMC7747683.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc7747683)

拖橇以后，实跑变快和姿势变化要分开验。

### [Effects of Resisted Versus Non-Resisted Sprint Training on Countermovement Jump and Sprint Force–Velocity Profile in Youth Footballers: A Randomised Controlled Trial](https://pmc.ncbi.nlm.nih.gov/articles/PMC13431325/)

Tomas Ulloa-Guerrero, Juan S. Ruiz, Renato Rodríguez, Rafael Tadeo-Herazo, Sergio Lopez-Betancourt, Hermin Palacio-Bedoya, Samuel Gaviria-Alzate, Andrés Rojas-Jaramillo（2026） · CC BY 4.0 · 37 段 · [原始 XML](coaching/PMC13431325.1.xml) · [本地阅读](http://127.0.0.1:8766/library/pmc13431325)

青少年抗阻跑和普通跑都要看实跑结果。
