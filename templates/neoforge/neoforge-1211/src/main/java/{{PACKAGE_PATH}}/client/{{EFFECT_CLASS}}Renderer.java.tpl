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

/**
 * 环形特效渲染器。只在客户端加载，由 {{MOD_CLASS}}Client 注册。
 * 渲染时先把实体状态提取为局部值，绘制过程不再访问实体对象。
 */
public class {{EFFECT_CLASS}}Renderer extends EntityRenderer<{{EFFECT_CLASS}}Entity> {
    private static final ResourceLocation TEXTURE =
            ResourceLocation.fromNamespaceAndPath({{MOD_CLASS}}.MODID, "textures/entity/glow.png");
    private static final float ROTATION_SPEED = {{ROTATION_SPEED}}F;
    private static final float PARTICLE_SCALE = {{PARTICLE_SCALE}}F;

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
        float radius = entity.getRadius();
        int argb = entity.getColor();
        int density = Math.max(1, entity.getDensity());
        float age = entity.tickCount + partialTick;
        float total = Math.max(1, entity.getTotalLife());

        float progress = Math.min(1.0F, age / total);
        float fadeIn = Math.min(1.0F, progress / 0.15F);
        float fadeOut = Math.min(1.0F, (1.0F - progress) / 0.25F);
        float alpha = Math.min(fadeIn, fadeOut);
        if (alpha <= 0.01F) {
            return;
        }

        int red = (argb >> 16) & 0xFF;
        int green = (argb >> 8) & 0xFF;
        int blue = argb & 0xFF;
        int alphaByte = (int) (alpha * 255.0F);

        float rotation = age * ROTATION_SPEED;
        float size = Math.max(0.25F, radius * PARTICLE_SCALE);

        // 跟随模式下改用客户端 owner 的插值位置作为锚点：特效实体自身的坐标按 updateInterval
        // 周期从服务端同步，直接用会明显滞后；owner 的位置与玩家模型渲染一致，可消除延迟。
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

        VertexConsumer consumer = buffer.getBuffer(RenderType.entityTranslucentEmissive(TEXTURE));
        PoseStack.Pose pose = poseStack.last();
        for (int i = 0; i < density; i++) {
            double angle = Math.PI * 2.0D * i / density + rotation;
            float x = (float) (Math.cos(angle) * radius);
            float z = (float) (Math.sin(angle) * radius);
            quad(consumer, pose, x, 0.03F, z, size, red, green, blue, alphaByte);
        }
        poseStack.popPose();
    }

    private static void quad(VertexConsumer consumer, PoseStack.Pose pose, float centerX, float y, float centerZ,
                             float halfSize, int red, int green, int blue, int alpha) {
        vertex(consumer, pose, centerX - halfSize, y, centerZ - halfSize, 0.0F, 0.0F, red, green, blue, alpha);
        vertex(consumer, pose, centerX - halfSize, y, centerZ + halfSize, 0.0F, 1.0F, red, green, blue, alpha);
        vertex(consumer, pose, centerX + halfSize, y, centerZ + halfSize, 1.0F, 1.0F, red, green, blue, alpha);
        vertex(consumer, pose, centerX + halfSize, y, centerZ - halfSize, 1.0F, 0.0F, red, green, blue, alpha);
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
