# CraftFX IR 与特效格式

## IR 结构

IR（Intermediate Representation）是工具与生成器之间的中间表示，使用 JSON 描述一个特效。完整约束见 [ir/schema.json](../ir/schema.json)。

```json
{
  "schemaVersion": 1,
  "id": "craftfx:healing_aura",
  "type": "ring",
  "params": {
    "radius": 2.0,
    "color": [0.2, 0.8, 1.0],
    "density": 32,
    "rotationSpeed": 0.02,
    "particleScale": 0.18
  },
  "lifecycle": {
    "mode": "follow",
    "lifetime": 400
  },
  "compatibility": {
    "neoforge": ["1.21.1"]
  }
}
```

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 固定为 `1` |
| `id` | `命名空间:路径`，例如 `mymod:healing_aura` |
| `type` | `ring` 或 `beam` |
| `params` | 类型对应的参数对象 |
| `lifecycle` | 播放模式与生命周期 |
| `compatibility` | 加载器到版本表达式的映射 |

## ring 参数

| 字段 | 必填 | 类型 | 范围 | 说明 |
| --- | --- | --- | --- | --- |
| `radius` | 是 | number | 0.25 – 16 | 光环半径（方块） |
| `color` | 是 | [number, number, number] | 0 – 1 | RGB 颜色 |
| `density` | 是 | integer | 1 – 256 | 环上光点数量 |
| `rotationSpeed` | 否 | number | -1 – 1 | 每 tick 旋转弧度，默认 0.02 |
| `particleScale` | 否 | number | 0.05 – 2 | 光点相对半径的尺寸，默认 0.18 |

## beam 参数

| 字段 | 必填 | 类型 | 范围 | 说明 |
| --- | --- | --- | --- | --- |
| `offset` | 是 | [number, number, number] | -16 – 16 | 起点相对实体的偏移 |
| `yaw` | 是 | number | -180 – 180 | 偏航角（度），0 指向 +Z（南），正值转向 -X（西） |
| `pitch` | 是 | number | -90 – 90 | 俯仰角（度），正值向下 |
| `length` | 是 | number | 0.5 – 32 | 光束长度（方块） |
| `width` | 是 | number | 0.05 – 2 | 截面宽度（方块） |
| `color` | 是 | [number, number, number] | 0 – 1 | RGB 颜色 |
| `density` | 是 | integer | 1 – 128 | 沿光束的切片数量 |
| `rotationSpeed` | 否 | number | -1 – 1 | 绕光束轴滚转速度 |

## lifecycle

```json
{
  "mode": "follow",
  "lifetime": 400
}
```

- `mode`：`follow` 跟随绑定实体，`burst` 定点播放。
- `lifetime`：总生命周期（tick），20 – 12000。

## compatibility

键为加载器名称，值为版本表达式数组，例如：

```json
{
  "neoforge": ["1.21.1", "1.21.2-1.21.8", "1.21.9+"]
}
```

## 远端特效清单

仓库的 `effects/manifest.json` 描述所有可下载特效：

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-12-05",
  "source": "https://github.com/xiaotang666/CraftFX",
  "effects": [
    {
      "id": "healing_aura",
      "names": { "zh-CN": "治愈光环", "en": "Healing Aura" },
      "description": { "zh-CN": "柔和的青色环形光点", "en": "Soft cyan ring particles" },
      "type": "ring",
      "file": "healing_aura.json",
      "sha1": "0ce4bb75e5f75ed5ba91678866fe34c9963db045",
      "author": "xiaotang666",
      "version": "1.0.0"
    }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `id` | 特效唯一标识 |
| `names` / `description` | 按语言提供的显示文本 |
| `type` | `ring` 或 `beam`，用于筛选 |
| `file` | 特效文件名，必须与清单同目录 |
| `sha1` | 特效文件内容的 SHA-1（40 位十六进制） |
| `author` / `version` | 作者与版本，用于更新检测 |

### 新增远端特效

1. 在 `effects/` 下添加特效 JSON，内容符合 IR 结构。
2. 计算文件 SHA-1：

   ```powershell
   (Get-FileHash .\effects\my_effect.json -Algorithm SHA1).Hash.ToLower()
   ```

3. 在 `manifest.json` 的 `effects` 数组中加入条目，填入 `file`、`sha1`、`version`。
4. 更新 `updatedAt` 并提交。

## 本地缓存

下载成功后：

- 特效文件保存在应用数据目录的 `effects/`。
- `effects/index.json` 记录：

```json
{
  "schemaVersion": 1,
  "effects": {
    "healing_aura": {
      "version": "1.0.0",
      "sha1": "0ce4bb75e5f75ed5ba91678866fe34c9963db045",
      "downloadedAt": "2026-12-05T12:00:00Z"
    }
  }
}
```

工具通过比较本地 `version` / `sha1` 与远端清单判断「未下载」「已下载」「有更新」。

文件名校验会拒绝 `manifest.json`、`index.json`、包含路径分隔符或 `..` 的名称，避免缓存目录被越权写入。
