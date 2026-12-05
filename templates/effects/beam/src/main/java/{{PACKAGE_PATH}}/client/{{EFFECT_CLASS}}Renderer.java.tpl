package {{PACKAGE}}.client;

import {{PACKAGE}}.{{EFFECT_CLASS}}Entity;
import {{PACKAGE}}.{{MOD_CLASS}};
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexConsumer;
import net.minecraft.client.renderer.LightTexture;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.renderer.RenderType;
import net.minecraft.client.renderer.entity.EntityRenderer;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.Entity;
import org.joml.Quaternionf;

/**
 * 定向光束渲染器。矩阵链：
 * translate(锚点差异) -> translate(offset) -> rotateY(-yaw) -> rotateX(pitch) -> rotateZ(roll) -> scale(width, width, 1)。
 * 光束沿局部 +Z 轴从 0 延伸到 length，交叉光带保证任意视角可见。
 */
public class {{EFFECT_CLASS}}Renderer extends EntityRenderer<{{EFFECT_CLASS}}Entity> {
    private static final ResourceLocation TEXTURE =
            ResourceLocation.fromNamespaceAndPath({{MOD_CLASS}}.MODID, "textures/entity/glow.png");
    private static final float ROLL_SPEED = {{ROLL_SPEED}}F;
    private static final float DEG_TO_RAD = (float) (Math.PI / 180.0D);

    public {{EFFECT_CLASS}}Renderer(EntityRendererProvider.Context context) {
        super(context);
        this.shadowRadius = 0.0F;
    }

    @Override
    public ResourceLocation getTextureLocation({{EFFECT_CLASS}}Entity entity) {
        return TEXTURE;
    }

    @Override
    public void render({{EFFECT_CLASS}}Entity entity, float entityYaw, float partialTick, PoseStack poseStack,
                       MultiBufferSource buffer, int packedLight) {
        int density = Math.max(1, entity.getDensity());
        float length = Math.max(0.05F, entity.getLength());
        float width = Math.max(0.01F, entity.getWidth());
        float age = entity.tickCount + partialTick;
        float total = Math.max(1, entity.getTotalLife());

        float progress = Math.min(1.0F, age / total);
        float fadeIn = Math.min(1.0F, progress / 0.15F);
        float fadeOut = Math.min(1.0F, (1.0F - progress) / 0.25F);
        float alpha = Math.min(fadeIn, fadeOut);
        if (alpha <= 0.01F) {
            return;
        }

        int argb = entity.getColor();
        int red = (argb >> 16) & 0xFF;
        int green = (argb >> 8) & 0xFF;
        int blue = argb & 0xFF;
        int alphaByte = (int) (alpha * 255.0F);

        // 与环形特效一致：FOLLOW 模式以客户端 owner 的插值位置作为锚点，消除同步延迟。
        Entity anchor = entity;
        if (entity.getMode() == {{EFFECT_CLASS}}Entity.MODE_FOLLOW) {
            Entity owner = entity.level().getEntity(entity.getOwnerId());
            if (owner != null) {
                anchor = owner;
            }
        }
        double anchorX = Mth.lerp(partialTick, anchor.xOld, anchor.getX());
        double anchorY = Mth.lerp(partialTick, anchor.yOld, anchor.getY());
        double anchorZ = Mth.lerp(partialTick, anchor.zOld, anchor.getZ());
        double selfX = Mth.lerp(partialTick, entity.xOld, entity.getX());
        double selfY = Mth.lerp(partialTick, entity.yOld, entity.getY());
        double selfZ = Mth.lerp(partialTick, entity.zOld, entity.getZ());

        poseStack.pushPose();
        poseStack.translate(anchorX - selfX, anchorY - selfY, anchorZ - selfZ);

        // 工具输入的位移/旋转/尺寸在此组合为矩阵，验证矩阵变换输入链路。
        // yaw 取负以匹配 Minecraft 视角约定：0 指向 +Z（南），90 指向 -X（西）。
        poseStack.translate(entity.getOffsetX(), entity.getOffsetY(), entity.getOffsetZ());
        poseStack.mulPose(new Quaternionf().rotateY(-entity.getYaw() * DEG_TO_RAD));
        poseStack.mulPose(new Quaternionf().rotateX(entity.getPitch() * DEG_TO_RAD));
        poseStack.mulPose(new Quaternionf().rotateZ(age * ROLL_SPEED));
        poseStack.scale(width, width, 1.0F);

        VertexConsumer consumer = buffer.getBuffer(RenderType.entityTranslucentEmissive(TEXTURE));
        PoseStack.Pose pose = poseStack.last();
        float half = 0.5F;
        for (int i = 0; i < density; i++) {
            float t0 = (float) i / density;
            float t1 = (float) (i + 1) / density;
            float z0 = t0 * length;
            float z1 = t1 * length;
            int alpha0 = (int) (alphaByte * fadeAt(t0));
            int alpha1 = (int) (alphaByte * fadeAt(t1));
            // 两条交叉光带（XZ 面与 YZ 面），叠加后从任意角度都能看到光束。
            ribbon(consumer, pose, half, z0, z1, alpha0, alpha1, red, green, blue, true);
            ribbon(consumer, pose, half, z0, z1, alpha0, alpha1, red, green, blue, false);
        }
        poseStack.popPose();
    }

    /** 两端渐隐、中段最亮。 */
    private static float fadeAt(float t) {
        float clamped = Math.max(0.0F, Math.min(1.0F, t));
        return (float) Math.pow(Math.sin(Math.PI * clamped), 0.6D);
    }

    private static void ribbon(VertexConsumer consumer, PoseStack.Pose pose, float half, float z0, float z1,
                               int alpha0, int alpha1, int red, int green, int blue, boolean horizontal) {
        if (horizontal) {
            quad(consumer, pose, -half, 0.0F, z0, -half, 0.0F, z1, half, 0.0F, z1, half, 0.0F, z0,
                    alpha0, alpha1, alpha1, alpha0, red, green, blue);
            quad(consumer, pose, half, 0.0F, z0, half, 0.0F, z1, -half, 0.0F, z1, -half, 0.0F, z0,
                    alpha0, alpha1, alpha1, alpha0, red, green, blue);
        } else {
            quad(consumer, pose, 0.0F, -half, z0, 0.0F, -half, z1, 0.0F, half, z1, 0.0F, half, z0,
                    alpha0, alpha1, alpha1, alpha0, red, green, blue);
            quad(consumer, pose, 0.0F, half, z0, 0.0F, half, z1, 0.0F, -half, z1, 0.0F, -half, z0,
                    alpha0, alpha1, alpha1, alpha0, red, green, blue);
        }
    }

    private static void quad(VertexConsumer consumer, PoseStack.Pose pose,
                             float x0, float y0, float z0, float x1, float y1, float z1,
                             float x2, float y2, float z2, float x3, float y3, float z3,
                             int alpha0, int alpha1, int alpha2, int alpha3,
                             int red, int green, int blue) {
        vertex(consumer, pose, x0, y0, z0, 0.0F, 0.5F, red, green, blue, alpha0);
        vertex(consumer, pose, x1, y1, z1, 0.0F, 0.5F, red, green, blue, alpha1);
        vertex(consumer, pose, x2, y2, z2, 1.0F, 0.5F, red, green, blue, alpha2);
        vertex(consumer, pose, x3, y3, z3, 1.0F, 0.5F, red, green, blue, alpha3);
    }

    private static void vertex(VertexConsumer consumer, PoseStack.Pose pose, float x, float y, float z,
                               float u, float v, int red, int green, int blue, int alpha) {
        consumer.addVertex(pose, x, y, z)
                .setColor(red, green, blue, alpha)
                .setUv(u, v)
                .setOverlay(OverlayTexture.NO_OVERLAY)
                .setLight(LightTexture.FULL_BRIGHT)
                .setNormal(pose, 0.0F, 1.0F, 0.0F);
    }
}
