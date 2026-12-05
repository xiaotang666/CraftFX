package {{PACKAGE}};

import {{PACKAGE}}.client.{{MOD_CLASS}}Client;
import com.mojang.brigadier.CommandDispatcher;
import com.mojang.logging.LogUtils;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.core.registries.Registries;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.MobCategory;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.loading.FMLEnvironment;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.registries.DeferredHolder;
import net.neoforged.neoforge.registries.DeferredRegister;
import org.slf4j.Logger;

@Mod({{MOD_CLASS}}.MODID)
public final class {{MOD_CLASS}} {
    public static final String MODID = "{{MODID}}";
    public static final Logger LOGGER = LogUtils.getLogger();

    public static final DeferredRegister<EntityType<?>> ENTITY_TYPES =
            DeferredRegister.create(Registries.ENTITY_TYPE, MODID);

    public static final DeferredHolder<EntityType<?>, EntityType<{{EFFECT_CLASS}}Entity>> {{EFFECT_CONST}} =
            ENTITY_TYPES.register("{{EFFECT_NAME}}", () -> EntityType.Builder
                    .of({{EFFECT_CLASS}}Entity::new, MobCategory.MISC)
                    .sized(0.5F, 0.5F)
                    .clientTrackingRange(10)
                    .updateInterval(3)
                    .build("{{EFFECT_NAME}}"));

    public {{MOD_CLASS}}(IEventBus modEventBus) {
        ENTITY_TYPES.register(modEventBus);
        NeoForge.EVENT_BUS.register(SpawnCommands.class);
        if (FMLEnvironment.dist == Dist.CLIENT) {
            {{MOD_CLASS}}Client.init(modEventBus);
        }
    }

    /** /{{MODID}} aura|burst —— 用于游戏内快速验证特效。 */
    private static final class SpawnCommands {
        private SpawnCommands() {
        }

        @SubscribeEvent
        public static void onRegisterCommands(RegisterCommandsEvent event) {
            CommandDispatcher<CommandSourceStack> dispatcher = event.getDispatcher();
            dispatcher.register(Commands.literal("{{MODID}}")
                    .then(Commands.literal("aura").executes(context ->
                            spawn(context.getSource().getPlayerOrException(), {{EFFECT_CLASS}}Entity.MODE_FOLLOW)))
                    .then(Commands.literal("burst").executes(context ->
                            spawn(context.getSource().getPlayerOrException(), {{EFFECT_CLASS}}Entity.MODE_BURST))));
        }

        private static int spawn(ServerPlayer player, byte mode) {
            {{EFFECT_CLASS}}Entity effect = {{EFFECT_CONST}}.get().create(player.level());
            if (effect == null) {
                return 0;
            }
            effect.setPos(player.getX(), player.getY(), player.getZ());
            effect.setMode(mode);
            if (mode == {{EFFECT_CLASS}}Entity.MODE_FOLLOW) {
                effect.setOwnerId(player.getId());
            }
            player.level().addFreshEntity(effect);
            return 1;
        }
    }
}
